"""Kafka tracking service: rebuilds vehicle trajectories and computes fluidity indicators."""
import argparse
from collections import OrderedDict, defaultdict
import json

from scenario_loader import load_scenario

TOPIC_OBSERVATIONS = "vehicle.observations"
TOPIC_INTERSECTION = "intersection.state"
TOPIC_SIMULATION = "simulation.events"
TOPIC_INDICATORS = "vehicle.indicators"
STOP_SPEED = 0.1
WINDOW_SECONDS = 60
DOWNSTREAM_BIN_M = 25.0


def stopped_starts(observations: list[dict]) -> int:
    """Count continuous stopped episodes (speed < 0.1 m/s)."""
    stopped = [o["speed"] < STOP_SPEED for o in observations]
    starts = 0
    for i, is_stopped in enumerate(stopped):
        if is_stopped and (i == 0 or not stopped[i - 1]):
            starts += 1
    return starts


def flow_window_start(sim_time: float, window_seconds: int = WINDOW_SECONDS) -> int:
    """Return tumbling window start in simulated seconds."""
    return int(sim_time // window_seconds * window_seconds)


def _obs_position(obs: dict):
    return obs["position"] if "position" in obs else obs.get("position_m")


def _obs_speed(obs: dict) -> float:
    return float(obs["speed"] if "speed" in obs else obs.get("speed_ms", 0.0))


def _obs_wait(obs: dict) -> float:
    return float(obs["waiting_time"] if "waiting_time" in obs else obs.get("waiting_s", 0.0))


def _obs_time(obs: dict) -> float:
    return float(obs["t"] if "t" in obs else obs.get("sim_time", 0.0))


def _run_id(event: dict) -> int:
    return int(event["simulation_id"] if "simulation_id" in event else event["run_id"])


def build_vehicle_indicator(
    run_id: int,
    vehicle_id: str,
    observations: list[dict],
    stop_line: float = 177.6,
    downstream_limit: float = 500.0,
) -> dict:
    """Build the final indicator record for one vehicle from its sorted observations."""
    normalized = []
    seen_keys = set()
    for raw in observations:
        t = _obs_time(raw)
        obs_type = raw.get("observation_type", "position")
        key = (t, obs_type)
        if key in seen_keys:
            continue
        seen_keys.add(key)
        normalized.append({
            "t": t,
            "observation_type": obs_type,
            "position": _obs_position(raw),
            "speed": _obs_speed(raw),
            "waiting_time": _obs_wait(raw),
            "edge": raw.get("edge"),
        })

    normalized.sort(key=lambda o: (o["t"], 0 if o["observation_type"] == "position" else 1))
    position_observations = [o for o in normalized if o["observation_type"] == "position"]
    first = position_observations[0] if position_observations else normalized[0]
    exits = [o for o in normalized if o["observation_type"] == "exit"]
    last = exits[-1] if exits else normalized[-1]

    last_observation_time = max(
        (o["t"] for o in exits),
        default=position_observations[-1]["t"] if position_observations else last["t"],
    )
    total_waiting_time = 0.0
    approach_wait = 0.0
    for index, observation in enumerate(position_observations):
        next_time = (
            position_observations[index + 1]["t"]
            if index + 1 < len(position_observations)
            else last_observation_time
        )
        stopped_seconds = max(0.0, next_time - observation["t"])
        if observation["speed"] < STOP_SPEED:
            total_waiting_time += stopped_seconds
            if observation["position"] is not None and observation["position"] <= stop_line + 5:
                approach_wait += stopped_seconds
    waited_at_intersection = approach_wait > 0
    downstream_points = [
        {
            "dx_m": round(o["position"] - stop_line, 2),
            "speed": o["speed"],
            "t": o["t"],
        }
        for o in position_observations
        if o["position"] is not None and stop_line < o["position"] <= stop_line + downstream_limit
    ]
    travel_time = last["t"] - first["t"]
    mean_speed = (
        sum(o["speed"] for o in position_observations) / len(position_observations)
        if position_observations
        else 0.0
    )

    return {
        "schema_version": 1,
        "event_type": "vehicle.indicators",
        "simulation_id": run_id,
        "run_id": run_id,
        "scope": "vehicle",
        "target_id": vehicle_id,
        "nature": "vehicle_summary",
        "start": first["t"],
        "end": last["t"],
        "value": float(travel_time),
        "vehicle_id": vehicle_id,
        "kind": "vehicle",
        "t": last["t"],
        "idempotency_key": f"{run_id}:vehicle:{vehicle_id}",
        "entry_t": first["t"],
        "exit_t": last["t"],
        "travel_time": travel_time,
        "stops": stopped_starts(position_observations),
        "approach_wait": float(approach_wait),
        "waited_at_intersection": waited_at_intersection,
        "mean_speed": mean_speed,
        "speed_over_time": [
            {"t": o["t"], "speed": o["speed"], "position": o["position"]}
            for o in position_observations
        ],
        "speed_over_distance": [
            {"position": o["position"], "speed": o["speed"], "t": o["t"]}
            for o in position_observations
        ],
        "downstream_speed_profile": downstream_points,
        "waiting_time": float(total_waiting_time),
    }


def _make_window_indicator(
    run_id: int,
    scope: str,
    target_id: str,
    nature: str,
    start: int,
    end: int,
    value,
    extra: dict | None = None,
) -> dict:
    record = {
        "schema_version": 1,
        "event_type": "vehicle.indicators",
        "simulation_id": run_id,
        "run_id": run_id,
        "scope": scope,
        "target_id": target_id,
        "nature": nature,
        "kind": nature,
        "start": start,
        "end": end,
        "t": start,
        "value": value,
        "idempotency_key": f"{run_id}:{scope}:{target_id}:{nature}:{start}:{end}",
    }
    if extra:
        record.update(extra)
    return record


class SuiviVehicules:
    """Maintains per-vehicle observation trajectories until exit or simulation end."""

    def __init__(self, stop_line: float = 177.6, downstream_limit: float = 500.0):
        self.default_stop_line = stop_line
        self.default_downstream_limit = downstream_limit
        self.stop_lines: dict[int, float] = {}
        self.downstream_limits: dict[int, float] = {}
        self.observations: dict[tuple[int, str], list[dict]] = {}
        self.seen_obs_keys: set[tuple[int, str, float, str]] = set()
        self.closed_keys: set[tuple[int, str]] = set()

    def configure_run(self, run_id: int, scenario_id: str | None) -> None:
        if not scenario_id:
            return
        try:
            cfg = load_scenario(scenario_id)
            if cfg.intersections:
                self.stop_lines[run_id] = cfg.intersections[0].stop_line_m
            self.downstream_limits[run_id] = cfg.zone_aval_m
        except FileNotFoundError:
            pass

    def traiterObservation(self, event: dict) -> dict | None:
        """Record a vehicle observation; returns closed trajectory indicator if observation_type == 'exit'."""
        run_id = _run_id(event)
        vehicle_id = event["vehicle_id"]
        t = _obs_time(event)
        obs_type = event.get("observation_type", "position")
        dedup_key = (run_id, vehicle_id, t, obs_type)
        if dedup_key in self.seen_obs_keys:
            return None
        self.seen_obs_keys.add(dedup_key)

        key = (run_id, vehicle_id)
        self.observations.setdefault(key, []).append(event)
        if obs_type == "exit":
            return self.cloturerTrajectoire(run_id, vehicle_id)
        return None

    def cloturerTrajectoire(self, run_id: int, vehicle_id: str) -> dict | None:
        """Close a vehicle trajectory once and compute its per-vehicle indicators."""
        key = (run_id, vehicle_id)
        if key in self.closed_keys:
            return None
        obs = self.observations.get(key)
        if not obs:
            return None
        self.closed_keys.add(key)
        stop_line = self.stop_lines.get(run_id, self.default_stop_line)
        downstream_limit = self.downstream_limits.get(run_id, self.default_downstream_limit)
        return build_vehicle_indicator(run_id, vehicle_id, obs, stop_line, downstream_limit)

    def cloturerTout(self, run_id: int) -> list[dict]:
        """Close all remaining open vehicle trajectories for a finished run."""
        results = []
        for key in sorted(list(self.observations)):
            if key[0] == run_id:
                ind = self.cloturerTrajectoire(run_id, key[1])
                if ind is not None:
                    results.append(ind)
        return results


class CalculateurIndicateurs:
    """Computes windowed segment, approach, throughput, and RF14 downstream speed indicators."""

    def __init__(self, window_seconds: int = WINDOW_SECONDS):
        self.window_seconds = window_seconds
        self.segment_speeds: dict[tuple[int, str, int], list[float]] = defaultdict(list)
        self.approach_samples: dict[tuple[int, str, int], list[dict]] = defaultdict(list)
        self.seen_approach_times: set[tuple[int, str, float]] = set()
        self.flow_counts: dict[tuple[int, int], int] = defaultdict(int)
        self.downstream_bins: dict[tuple[int, bool, int], list[float]] = defaultdict(list)
        self.latest_time: dict[int, float] = {}
        self.emitted_windows: set[tuple[int, int]] = set()
        self.seen_observation_keys: set[tuple[int, str, float, str]] = set()
        self.seen_intersection_keys: set[tuple[int, str, float]] = set()

    def record_observation(self, event: dict) -> None:
        run_id = _run_id(event)
        t = _obs_time(event)
        key = (run_id, str(event.get("vehicle_id", "")), t, event.get("observation_type", "position"))
        if key in self.seen_observation_keys:
            return
        self.seen_observation_keys.add(key)
        self.latest_time[run_id] = max(t, self.latest_time.get(run_id, t))
        if event.get("observation_type", "position") != "position":
            return
        edge = event.get("edge")
        if edge:
            w = flow_window_start(t, self.window_seconds)
            self.segment_speeds[(run_id, edge, w)].append(_obs_speed(event))

    def record_intersection_state(self, event: dict) -> None:
        run_id = _run_id(event)
        t = _obs_time(event)
        intersection_id = str(event.get("intersection_id", "I1"))
        event_key = (run_id, intersection_id, t)
        if event_key in self.seen_intersection_keys:
            return
        self.seen_intersection_keys.add(event_key)
        self.latest_time[run_id] = max(t, self.latest_time.get(run_id, t))
        w = flow_window_start(t, self.window_seconds)
        for road in event.get("roads", []):
            road_id = road.get("road")
            if not road_id:
                continue
            dedup = (run_id, road_id, t)
            if dedup in self.seen_approach_times:
                continue
            self.seen_approach_times.add(dedup)
            self.approach_samples[(run_id, road_id, w)].append(road)

    def record_vehicle_indicator(self, indicator: dict) -> list[dict]:
        """Record completed vehicle for throughput and RF14 downstream profile; emit updated flow if exited."""
        run_id = _run_id(indicator)
        emitted = []
        waited = bool(indicator.get("waited_at_intersection"))
        for pt in indicator.get("downstream_speed_profile", []):
            bin_start = int(pt["dx_m"] // DOWNSTREAM_BIN_M * DOWNSTREAM_BIN_M)
            self.downstream_bins[(run_id, waited, bin_start)].append(float(pt["speed"]))

        if indicator.get("exit_t") is not None and indicator.get("entry_t") is not None:
            exit_t = float(indicator["exit_t"])
            w = flow_window_start(exit_t, self.window_seconds)
            self.flow_counts[(run_id, w)] += 1
            count = self.flow_counts[(run_id, w)]
            hourly = count * 3600.0 / self.window_seconds
            emitted.append({
                "schema_version": 1,
                "event_type": "vehicle.indicators",
                "simulation_id": run_id,
                "run_id": run_id,
                "scope": "boulevard",
                "target_id": "boulevard",
                "nature": "throughput",
                "kind": "flow",
                "t": w,
                "start": w,
                "end": w + self.window_seconds,
                "value": float(count),
                "window_start": w,
                "window_seconds": self.window_seconds,
                "completed_vehicles": count,
                "hourly_equivalent": float(hourly),
                "idempotency_key": f"{run_id}:flow:{w}",
            })
        return emitted

    def flush_completed_windows(self, run_id: int, up_to_window: int | None = None) -> list[dict]:
        """Emit segment and approach indicators for windows strictly before up_to_window (or all if None)."""
        windows = {
            w for (r, _target, w) in list(self.segment_speeds) + list(self.approach_samples)
            if r == run_id and (up_to_window is None or w < up_to_window)
        }
        results = []
        for w in sorted(windows):
            if (run_id, w) in self.emitted_windows:
                continue
            self.emitted_windows.add((run_id, w))
            end = w + self.window_seconds

            for (r, edge, win), speeds in sorted(self.segment_speeds.items()):
                if r == run_id and win == w and speeds:
                    results.append(_make_window_indicator(
                        run_id, "segment", edge, "mean_speed", w, end,
                        round(sum(speeds) / len(speeds), 3),
                    ))

            for (r, road_id, win), samples in sorted(self.approach_samples.items()):
                if r == run_id and win == w and samples:
                    queues = [float(s["queue"]) for s in samples if s.get("queue") is not None]
                    avg_waits = [float(s["avg_wait"]) for s in samples if s.get("avg_wait") is not None]
                    max_waits = [float(s["max_wait"]) for s in samples if s.get("max_wait") is not None]
                    if queues:
                        results.append(_make_window_indicator(
                            run_id, "approach", road_id, "queue_length", w, end,
                            round(sum(queues) / len(queues), 3),
                        ))
                    if avg_waits:
                        results.append(_make_window_indicator(
                            run_id, "approach", road_id, "mean_wait", w, end,
                            round(sum(avg_waits) / len(avg_waits), 3),
                        ))
                    if max_waits:
                        results.append(_make_window_indicator(
                            run_id, "approach", road_id, "max_wait", w, end,
                            round(max(max_waits), 3),
                        ))
        return results

    def build_downstream_profiles(self, run_id: int, end_time: float) -> list[dict]:
        """Build RF14 aggregated downstream speed profiles for waited vs non-waited vehicles."""
        results = []
        for waited, target in ((True, "waited"), (False, "not_waited")):
            bins = sorted(
                (b, speeds)
                for (r, w_flag, b), speeds in self.downstream_bins.items()
                if r == run_id and w_flag == waited and speeds
            )
            if not bins:
                continue
            profile = [
                {"dx_m": b, "mean_speed": round(sum(s) / len(s), 3), "samples": len(s)}
                for b, s in bins
            ]
            overall_mean = round(
                sum(sum(s) for _, s in bins) / sum(len(s) for _, s in bins), 3
            )
            results.append(_make_window_indicator(
                run_id,
                "boulevard",
                target,
                "downstream_speed_profile",
                0,
                int(end_time),
                overall_mean,
                extra={"profile": profile},
            ))
        return results


class TrackingState:
    """Facade combining SuiviVehicules and CalculateurIndicateurs."""

    def __init__(self, stop_line: float = 177.6, downstream_limit: float = 500.0):
        self.suivi = SuiviVehicules(stop_line=stop_line, downstream_limit=downstream_limit)
        self.calculateur = CalculateurIndicateurs()
        # Preserve direct attribute references for callers/tests inspecting them.
        self.observations = self.suivi.observations
        self.flow_counts = self.calculateur.flow_counts
        self.published_vehicle_keys = self.suivi.closed_keys
        self.pending_finishes: dict[int, dict] = {}
        self.finalized_runs: OrderedDict[int, None] = OrderedDict()
        self.emitted_indicator_keys: dict[int, set[str]] = defaultdict(set)

    def _remember_indicators(self, run_id: int, indicators: list[dict]) -> None:
        keys = self.emitted_indicator_keys[run_id]
        for indicator in indicators:
            if indicator.get("event_type") == "vehicle.indicators" and indicator.get("idempotency_key"):
                keys.add(str(indicator["idempotency_key"]))

    def _seen_count(self, keys: set, run_id: int) -> int:
        return sum(1 for key in keys if key[0] == run_id)

    def _finish_if_complete(self, run_id: int) -> list[dict]:
        finish = self.pending_finishes.get(run_id)
        if finish is None:
            return []
        counts = finish.get("topic_counts")
        expected_observations = counts.get(TOPIC_OBSERVATIONS) if isinstance(counts, dict) else None
        expected_intersections = counts.get(TOPIC_INTERSECTION) if isinstance(counts, dict) else None
        if expected_observations is not None and self._seen_count(self.suivi.seen_obs_keys, run_id) < int(expected_observations):
            return []
        if expected_intersections is not None and self._seen_count(self.calculateur.seen_intersection_keys, run_id) < int(expected_intersections):
            return []

        emitted = []
        for closed in self.suivi.cloturerTout(run_id):
            emitted.append(closed)
            self.calculateur.record_vehicle_indicator(closed)
        emitted.extend(self.calculateur.flush_completed_windows(run_id, up_to_window=None))
        emitted.extend(self.calculateur.build_downstream_profiles(run_id, _obs_time(finish)))
        self._remember_indicators(run_id, emitted)
        emitted.append({
            "schema_version": 1,
            "event_type": "tracking.completed",
            "simulation_id": run_id,
            "run_id": run_id,
            "sim_time": _obs_time(finish),
            "indicator_count": len(self.emitted_indicator_keys.get(run_id, set())),
            "idempotency_key": f"{run_id}:tracking-complete",
        })
        self.pending_finishes.pop(run_id, None)
        self.finalized_runs[run_id] = None
        self.finalized_runs.move_to_end(run_id)
        if len(self.finalized_runs) > 5000:
            self.finalized_runs.popitem(last=False)
        self.emitted_indicator_keys.pop(run_id, None)
        self._clear_run_state(run_id)
        return emitted

    def _clear_run_state(self, run_id: int) -> None:
        for key in [key for key in self.suivi.observations if key[0] == run_id]:
            self.suivi.observations.pop(key, None)
        self.suivi.seen_obs_keys.difference_update({key for key in self.suivi.seen_obs_keys if key[0] == run_id})
        self.suivi.closed_keys.difference_update({key for key in self.suivi.closed_keys if key[0] == run_id})
        self.suivi.stop_lines.pop(run_id, None)
        self.suivi.downstream_limits.pop(run_id, None)
        for key in [key for key in self.calculateur.segment_speeds if key[0] == run_id]:
            self.calculateur.segment_speeds.pop(key, None)
        for key in [key for key in self.calculateur.approach_samples if key[0] == run_id]:
            self.calculateur.approach_samples.pop(key, None)
        self.calculateur.seen_approach_times.difference_update(
            {key for key in self.calculateur.seen_approach_times if key[0] == run_id}
        )
        for key in [key for key in self.calculateur.flow_counts if key[0] == run_id]:
            self.calculateur.flow_counts.pop(key, None)
        for key in [key for key in self.calculateur.downstream_bins if key[0] == run_id]:
            self.calculateur.downstream_bins.pop(key, None)
        self.calculateur.latest_time.pop(run_id, None)
        self.calculateur.emitted_windows.difference_update(
            {key for key in self.calculateur.emitted_windows if key[0] == run_id}
        )
        self.calculateur.seen_observation_keys.difference_update(
            {key for key in self.calculateur.seen_observation_keys if key[0] == run_id}
        )
        self.calculateur.seen_intersection_keys.difference_update(
            {key for key in self.calculateur.seen_intersection_keys if key[0] == run_id}
        )

    def apply(self, event: dict) -> list[dict]:
        event_type = event.get("event_type")
        run_id = _run_id(event)

        if run_id in self.finalized_runs:
            return []

        if event_type == "simulation.started":
            self.suivi.configure_run(run_id, event.get("scenario_id"))
            return []

        if event_type == "vehicle.observation":
            self.calculateur.record_observation(event)
            emitted = []
            closed = self.suivi.traiterObservation(event)
            if closed is not None:
                emitted.append(closed)
                if event.get("observation_type") == "exit":
                    emitted.extend(self.calculateur.record_vehicle_indicator(closed))
            current_w = flow_window_start(_obs_time(event))
            emitted.extend(self.calculateur.flush_completed_windows(run_id, up_to_window=current_w))
            self._remember_indicators(run_id, emitted)
            emitted.extend(self._finish_if_complete(run_id))
            return emitted

        if event_type == "intersection.state":
            self.calculateur.record_intersection_state(event)
            current_w = flow_window_start(_obs_time(event))
            emitted = self.calculateur.flush_completed_windows(run_id, up_to_window=current_w)
            self._remember_indicators(run_id, emitted)
            emitted.extend(self._finish_if_complete(run_id))
            return emitted

        if event_type == "simulation.finished":
            self.pending_finishes[run_id] = event
            if len(self.pending_finishes) > 5000:
                oldest_run_id = next(iter(self.pending_finishes))
                self.pending_finishes.pop(oldest_run_id, None)
            return self._finish_if_complete(run_id)

        return []


class KafkaIndicatorPublisher:
    def __init__(self, servers: str):
        from kafka import KafkaConsumer, KafkaProducer

        self.consumer = KafkaConsumer(
            TOPIC_OBSERVATIONS,
            TOPIC_INTERSECTION,
            TOPIC_SIMULATION,
            bootstrap_servers=servers,
            auto_offset_reset="earliest",
            enable_auto_commit=False,
            group_id="vehicle-tracking",
            value_deserializer=lambda b: json.loads(b.decode("utf-8")),
        )
        self.producer = KafkaProducer(
            bootstrap_servers=servers,
            key_serializer=lambda k: str(k).encode("utf-8"),
            value_serializer=lambda v: json.dumps(v).encode("utf-8"),
            linger_ms=5,
        )

    def close(self) -> None:
        self.producer.flush()
        self.producer.close()
        self.consumer.close()

    def publish(self, indicators: list[dict]):
        futures = []
        for indicator in indicators:
            key = str(indicator.get("simulation_id", indicator["run_id"]))
            futures.append(self.producer.send(TOPIC_INDICATORS, key=key, value=indicator))
        return futures


def run_kafka(args, state: TrackingState) -> None:
    publisher = KafkaIndicatorPublisher(args.bootstrap)
    print("Tracking service started")
    try:
        # The trajectory state is in memory, so replay retained source events
        # from the beginning after a restart. Indicator idempotency keys make
        # the replay safe and rebuild state for simulations that were active.
        while not publisher.consumer.assignment():
            publisher.consumer.poll(timeout_ms=100)
        publisher.consumer.seek_to_beginning(*publisher.consumer.assignment())
        while True:
            records = publisher.consumer.poll(timeout_ms=1000, max_records=500)
            futures = []
            for messages in records.values():
                for message in messages:
                    futures.extend(publisher.publish(state.apply(message.value)))
            # Commit source offsets only after every derived event has reached
            # Kafka. A crash before commit replays the batch; backend writes are
            # idempotent by key.
            for future in futures:
                future.get(timeout=15)
            publisher.producer.flush()
            if records:
                publisher.consumer.commit()
    except KeyboardInterrupt:
        print("Stopping tracking service")
    finally:
        publisher.close()


def run_file(args, state: TrackingState) -> None:
    with open(args.file, encoding="utf-8") as source, open(args.out, "w", encoding="utf-8") as output:
        for line in source:
            event = json.loads(line)
            for indicator in state.apply(event):
                output.write(json.dumps(indicator) + "\n")
    print(f"Tracking indicators written to {args.out}")


def parse_args():
    parser = argparse.ArgumentParser(description="Vehicle observation tracker")
    parser.add_argument("--bootstrap", default="localhost:29092")
    parser.add_argument("--file", help="read vehicle observations or split dry-run JSONL file")
    parser.add_argument("--out", default="vehicle_indicators.jsonl")
    parser.add_argument("--stop-line", type=float, default=177.6)
    parser.add_argument("--once", action="store_true", help="run file mode once and exit")
    return parser


def main() -> None:
    parser = parse_args()
    args = parser.parse_args()
    state = TrackingState(args.stop_line)
    if args.file:
        run_file(args, state)
    else:
        run_kafka(args, state)


if __name__ == "__main__":
    main()
