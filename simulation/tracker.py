"""
Tracking service (offline version): reads vehicle_events.jsonl and computes
per-vehicle indicators and plots. It never talks to SUMO.

Usage:
    python tracker.py
    python tracker.py --vehicle blvd_east.20 --warmup 300 --window 600 1000
"""
import argparse

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd

STOP_SPEED = 0.1  # m/s: below this the vehicle is considered stopped


def load(path):
    return pd.read_json(path, lines=True).sort_values(["veh", "t"])


def vehicle_table(df, stop_line):
    """One row per vehicle: travel time, stops, cumulative wait in the approach zone."""
    rows = []
    for veh, g in df.groupby("veh"):
        stopped = g["speed"] < STOP_SPEED
        starts = (stopped & ~stopped.shift(fill_value=False)).sum()
        approach = g["x"] <= stop_line + 5
        rows.append({
            "veh": veh,
            "entry_t": g["t"].iloc[0],
            "exit_t": g["t"].iloc[-1],
            "x_first": g["x"].iloc[0],
            "x_last": g["x"].iloc[-1],
            "travel_time": g["t"].iloc[-1] - g["t"].iloc[0],
            "stops": int(starts),
            "approach_wait": float((stopped & approach).sum()),
            "mean_speed": g["speed"].mean(),
        })
    return pd.DataFrame(rows)


def wait_class(w):
    return "no wait" if w == 0 else ("1-10 s" if w <= 10 else ">10 s")


def main(a):
    df = load(a.events)
    zone_end = df["x"].max()
    stop_line = a.stop_line

    vt = vehicle_table(df, stop_line)
    # keep vehicles that crossed the whole zone and entered after the warm-up
    vt = vt[(vt.entry_t >= a.warmup) & (vt.x_first < 30) & (vt.x_last > zone_end - 30)].copy()
    vt["wait_class"] = vt["approach_wait"].apply(wait_class)
    vt.to_csv("vehicle_summary.csv", index=False)
    ok = df[df["veh"].isin(vt["veh"])].merge(vt[["veh", "wait_class"]], on="veh")

    # ---- indicators
    print(f"Vehicles analysed: {len(vt)} (entered after {a.warmup:.0f} s, full trajectory)")
    print(f"Travel time of the zone  : mean {vt.travel_time.mean():.1f} s, max {vt.travel_time.max():.1f} s")
    print(f"Cumulative wait (approach): mean {vt.approach_wait.mean():.1f} s, max {vt.approach_wait.max():.1f} s")
    print(f"Stops per vehicle        : mean {vt.stops.mean():.2f}; vehicles with >=1 stop: {(vt.stops > 0).mean() * 100:.0f} %")
    print(f"Mean speed               : {ok.speed.mean():.2f} m/s")
    print("Wait classes:", vt.wait_class.value_counts().to_dict())

    # mean speed per 100 m segment
    seg = ok.assign(segment=(ok.x // 100 * 100).astype(int)).groupby("segment")["speed"].agg(["mean", "count"])
    seg.to_csv("segment_speeds.csv")

    # ---- V1 + V2: one vehicle
    veh = a.vehicle or vt.sort_values("approach_wait").iloc[-1]["veh"]
    g = df[df["veh"] == veh]
    stopped = g[g["speed"] < STOP_SPEED]
    fig, ax = plt.subplots(2, 1, figsize=(9, 7))
    ax[0].plot(g["t"], g["speed"])
    ax[0].scatter(stopped["t"], stopped["speed"], color="red", s=14, label="stopped")
    ax[0].set_xlabel("Simulated time (s)"); ax[0].set_ylabel("Speed (m/s)")
    ax[0].set_title(f"Vehicle {veh}: speed over time"); ax[0].legend()
    ax[1].plot(g["x"], g["speed"])
    ax[1].axvline(stop_line, color="k", linestyle="--", label="stop line")
    ax[1].set_xlabel("Position along the boulevard (m)"); ax[1].set_ylabel("Speed (m/s)")
    ax[1].set_title("Speed over distance"); ax[1].legend()
    fig.tight_layout(); fig.savefig("vehicle_profile.png", dpi=120); plt.close(fig)

    # ---- V3: space-time diagram
    w = df[(df["t"] >= a.window[0]) & (df["t"] <= a.window[1])]
    fig, ax = plt.subplots(figsize=(10, 6))
    sc = ax.scatter(w["t"], w["x"], c=w["speed"], s=3, cmap="RdYlGn", vmin=0, vmax=14)
    ax.axhline(stop_line, color="k", linestyle="--", linewidth=1)
    ax.set_xlabel("Simulated time (s)"); ax.set_ylabel("Position along the boulevard (m)")
    ax.set_title("Space-time diagram (colour = speed)")
    fig.colorbar(sc, label="Speed (m/s)")
    fig.tight_layout(); fig.savefig("space_time.png", dpi=120); plt.close(fig)

    # ---- V4 + V6: wait histogram and speed profiles per wait class
    fig, ax = plt.subplots(1, 2, figsize=(12, 5))
    ax[0].hist(vt["approach_wait"], bins=20)
    ax[0].set_xlabel("Cumulative wait in the approach zone (s)"); ax[0].set_ylabel("Vehicles")
    ax[0].set_title("Distribution of waiting times")
    bins = np.arange(0, zone_end + 25, 25)
    ok = ok.assign(bin=pd.cut(ok["x"], bins, labels=bins[:-1] + 12.5).astype(float))
    for cls, grp in ok.groupby("wait_class"):
        prof = grp.groupby("bin")["speed"].mean()
        n = vt[vt.wait_class == cls].shape[0]
        ax[1].plot(prof.index, prof.values, label=f"{cls} (n={n})")
    ax[1].axvline(stop_line, color="k", linestyle="--")
    ax[1].set_xlabel("Position along the boulevard (m)"); ax[1].set_ylabel("Mean speed (m/s)")
    ax[1].set_title("Speed profile by waiting class"); ax[1].legend()
    fig.tight_layout(); fig.savefig("overview.png", dpi=120); plt.close(fig)
    print(f"Plotted vehicle {veh}. Saved: vehicle_profile.png, space_time.png, overview.png, "
          "vehicle_summary.csv, segment_speeds.csv")


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--events", default="vehicle_events.jsonl")
    p.add_argument("--stop-line", type=float, default=177.6, help="stop line position (m)")
    p.add_argument("--warmup", type=float, default=300, help="ignore vehicles entering before (s)")
    p.add_argument("--vehicle", help="vehicle id for the speed profile (default: longest wait)")
    p.add_argument("--window", type=float, nargs=2, default=[600, 1000],
                   help="time window of the space-time diagram (s)")
    main(p.parse_args())