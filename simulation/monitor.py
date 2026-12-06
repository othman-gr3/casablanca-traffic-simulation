"""
Milestone 1: monitor a boulevard and an intersection with SUMO + TraCI.

Usage:
    python monitor.py --cfg casablanca.sumocfg --tls <id> --steps 3600
    python monitor.py --cfg casablanca.sumocfg --gui

Outputs:
    metrics_roads.csv      one row per second per incoming road of the intersection
    metrics_boulevard.csv  one row per second for the boulevard mean speed
    vehicle_events.jsonl   one line per vehicle per second on the boulevard
    metrics.png            plots (speed evolution + waiting times)
"""
import argparse
import csv
import json
import os
import sys

if "SUMO_HOME" in os.environ:
    sys.path.append(os.path.join(os.environ["SUMO_HOME"], "tools"))

import traci  # noqa: E402

CORRIDOR = ["250426641#0", "250426641#1", "250426641#3"]  # boulevard, in order


def incoming_edges(tls_id):
    """Group the lanes controlled by the traffic light into incoming roads (edges)."""
    edges = []
    for lane in traci.trafficlight.getControlledLanes(tls_id):
        edge = lane.rsplit("_", 1)[0]
        if edge not in edges:
            edges.append(edge)
    return edges


def road_metrics(edge):
    """Speed, queue and waiting-time indicators for one road at the current step."""
    vehicles = traci.edge.getLastStepVehicleIDs(edge)
    waits = [traci.vehicle.getWaitingTime(v) for v in vehicles]
    return {
        "avg_speed": traci.edge.getLastStepMeanSpeed(edge),
        "queue": traci.edge.getLastStepHaltingNumber(edge),
        "n_vehicles": len(vehicles),
        "min_wait": min(waits) if waits else 0.0,
        "avg_wait": sum(waits) / len(waits) if waits else 0.0,
        "max_wait": max(waits) if waits else 0.0,
    }


def boulevard_speed(edges):
    """Mean speed (m/s) of all vehicles currently on the boulevard edges."""
    speeds = []
    for edge in edges:
        for v in traci.edge.getLastStepVehicleIDs(edge):
            speeds.append(traci.vehicle.getSpeed(v))
    return sum(speeds) / len(speeds) if speeds else 0.0


def run(args):
    binary = "sumo-gui" if args.gui else "sumo"
    traci.start([binary, "-c", args.cfg, "--start", "--quit-on-end"])

    tls_id = args.tls or traci.trafficlight.getIDList()[0]
    roads = incoming_edges(tls_id)
    boulevard = args.boulevard or roads
    print(f"Intersection: {tls_id} | incoming roads: {roads} | boulevard: {boulevard}")

    # position of each corridor edge along the boulevard (metres, increasing downstream)
    lengths = [traci.lane.getLength(e + "_0") for e in CORRIDOR]
    offsets = [sum(lengths[:i]) for i in range(len(lengths))]
    print("Stop line at x =", round(offsets[1] + lengths[1], 1), "m")

    f_roads = open("metrics_roads.csv", "w", newline="")
    f_blvd = open("metrics_boulevard.csv", "w", newline="")
    events = open("vehicle_events.jsonl", "w")
    w_roads = csv.writer(f_roads)
    w_blvd = csv.writer(f_blvd)
    w_roads.writerow(["time", "intersection", "road", "avg_speed", "queue",
                      "n_vehicles", "min_wait", "avg_wait", "max_wait"])
    w_blvd.writerow(["time", "boulevard_avg_speed"])

    try:
        step = 0
        while step < args.steps and traci.simulation.getMinExpectedNumber() > 0:
            traci.simulationStep()
            t = traci.simulation.getTime()

            for road in roads:
                m = road_metrics(road)
                w_roads.writerow([t, tls_id, road, round(m["avg_speed"], 2), m["queue"],
                                  m["n_vehicles"], m["min_wait"], round(m["avg_wait"], 2),
                                  m["max_wait"]])
            w_blvd.writerow([t, round(boulevard_speed(boulevard), 2)])

            # one event per vehicle per second on the boulevard
            for i, edge in enumerate(CORRIDOR):
                for v in traci.edge.getLastStepVehicleIDs(edge):
                    x = offsets[i] + traci.vehicle.getLanePosition(v)
                    events.write(json.dumps({
                        "t": t, "veh": v, "x": round(x, 1),
                        "speed": round(traci.vehicle.getSpeed(v), 2),
                        "wait": traci.vehicle.getWaitingTime(v)}) + "\n")
            step += 1
    finally:  # "stop" = close TraCI cleanly, data already written stays valid
        f_roads.close()
        f_blvd.close()
        events.close()
        traci.close()

    plot()


def plot():
    import matplotlib.pyplot as plt
    import pandas as pd

    roads = pd.read_csv("metrics_roads.csv")
    blvd = pd.read_csv("metrics_boulevard.csv")

    fig, axes = plt.subplots(3, 1, figsize=(10, 9), sharex=True)
    axes[0].plot(blvd["time"], blvd["boulevard_avg_speed"])
    axes[0].set_ylabel("Boulevard speed (m/s)")
    axes[0].set_title("Evolution of speed on the boulevard")

    for road, df in roads.groupby("road"):
        axes[1].plot(df["time"], df["max_wait"], label=road)
        axes[2].plot(df["time"], df["min_wait"], label=road)
    axes[1].set_ylabel("Max waiting time (s)")
    axes[2].set_ylabel("Min waiting time (s)")
    axes[2].set_xlabel("Simulation time (s)")
    axes[1].legend()
    fig.tight_layout()
    fig.savefig("metrics.png", dpi=120)
    print("Saved metrics.png")


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--cfg", required=True, help="path to the .sumocfg file")
    p.add_argument("--steps", type=int, default=600)
    p.add_argument("--tls", help="traffic light id (default: first one in the network)")
    p.add_argument("--boulevard", nargs="*", help="edge ids that make up the boulevard")
    p.add_argument("--gui", action="store_true")
    run(p.parse_args())