"""Simulation service runner (BoucleSimulation): SUMO + synchronous controllers + async Kafka publishing."""
import argparse
import json
import os
import sys
import time

from event_publisher import DryRunSink, EventPublisher, KafkaSink, LEGACY_TOPIC, TOPICS
from scenario_loader import load_scenario
from signal_control import FixedPlanController, MaxPressureController, SignalStateMachine
from sumo_connector import SumoConnector


def envelope(simulation_id: int, intersection_id: str | None, event_type: str, sim_time: float, payload: dict) -> dict:
    """Envelope shared across all simulation Kafka topics."""
    return {
        "schema_version": 1,
        "event_type": event_type,
        "simulation_id": simulation_id,
        "run_id": simulation_id,
        "intersection_id": intersection_id,
        "sim_time": sim_time,
        "t": sim_time,
        **payload,
    }


def _build_controllers(connector: SumoConnector, scenario, mode: str) -> tuple[list, list[str]]:
    controllers = []
    monitored_lanes: set[str] = set()
    # Intersections are already sorted by increasing id in ScenarioConfig.
    for inter in scenario.intersections:
        greens, movements, lanes = connector.load_intersection_topology(inter)
        monitored_lanes.update(lanes)
        sm = SignalStateMachine(
            greens,
            vert_min=inter.vert_min,
            jaune=inter.jaune,
            tout_rouge=inter.tout_rouge,
        )
        if mode == "MAXPRESSURE":
            ctrl = MaxPressureController(inter.id, inter.tls_id, sm, movements, vert_max=inter.vert_max)
        else:
            plan = [(step.phase_index, step.duration_s) for step in inter.fixed_plan]
            ctrl = FixedPlanController(inter.id, inter.tls_id, sm, plan)
        connector.set_signal_state(inter.tls_id, sm.current_sumo_state)
        controllers.append(ctrl)
    return controllers, sorted(monitored_lanes)


def _create_publisher(args) -> EventPublisher:
    if args.dry_run:
        return EventPublisher(DryRunSink(args.dry_run))
    try:
        return EventPublisher(KafkaSink(args.bootstrap))
    except Exception as exc:
        sys.exit(
            f"Cannot connect to Kafka at {args.bootstrap}: {exc}\n"
            "Is 'docker compose up -d' running?"
        )


def run(args) -> None:
    scenario = load_scenario(args.scenario)
    seed = args.seed if args.seed is not None else scenario.seed_default
    max_steps = args.steps if args.steps is not None else scenario.duree_simulee
    mode = args.controller.upper()
    sim_id = args.run_id

    publisher = _create_publisher(args)
    connector = SumoConnector()

    try:
        connector.start(scenario, seed=seed, gui=args.gui, cfg_override=args.cfg)
        controllers, monitored_lanes = _build_controllers(connector, scenario, mode)
    except Exception as exc:
        publisher.publish(
            TOPICS["simulation"],
            sim_id,
            envelope(
                sim_id,
                scenario.intersections[0].id if scenario.intersections else None,
                "simulation.finished",
                0.0,
                {
                    "type": "EN_ERREUR",
                    "status": "error",
                    "controller": mode,
                    "scenario_id": scenario.id,
                    "seed": seed,
                    "message": str(exc),
                },
            ),
        )
        publisher.close()
        connector.close()
        raise

    if args.ready_file:
        with open(args.ready_file, "w", encoding="utf-8") as rf:
            rf.write("ready\n")

    primary_intersection = controllers[0].intersection_id if controllers else "I1"
    print(
        f"simulation_id={sim_id} | scenario={scenario.id} | seed={seed} | "
        f"mode={mode} | intersections={[c.intersection_id for c in controllers]}"
    )

    sent = 0
    previous_vehicle_ids: set[str] = set()
    final_type = "TERMINEE"
    final_status = "finished"
    error_message = None

    try:
        publisher.publish(
            TOPICS["simulation"],
            sim_id,
            envelope(
                sim_id,
                primary_intersection,
                "simulation.started",
                connector.get_time(),
                {
                    "type": "DEMARREE",
                    "status": "running",
                    "controller": mode,
                    "scenario_id": scenario.id,
                    "seed": seed,
                    "steps_requested": max_steps,
                    "steps_completed": 0,
                    "message": "Simulation started",
                },
            ),
        )

        while sent < max_steps and connector.has_pending_vehicles():
            if args.stop_file and os.path.exists(args.stop_file):
                print("Stop requested: ending the simulation cleanly")
                final_type = "ARRETEE"
                final_status = "stopped"
                break

            # 1. Read SUMO state at start of step
            snapshot = connector.read_step_state(scenario, monitored_lanes)
            step_decisions = []

            # 2. Controllers decide synchronously in increasing intersection_id order
            for ctrl in controllers:
                sumo_state, decision = ctrl.decide(snapshot.sim_time, snapshot.queues_by_lane)
                # 3. Apply signals to SUMO
                connector.set_signal_state(ctrl.tls_id, sumo_state)
                if decision is not None:
                    step_decisions.append((ctrl, decision))

            # 4. Advance SUMO 1 step (1 simulated second)
            sim_time = connector.step()
            map_vehicles = connector.read_map_vehicles()

            # 5. Publish events asynchronously (never blocking the sim loop)
            for idx, ctrl in enumerate(controllers):
                roads = snapshot.roads_by_intersection.get(ctrl.intersection_id, [])
                queues_map = {r["road"]: r["queue"] for r in roads}
                inter_payload = {
                    "controller": mode,
                    "phase": ctrl.label,
                    "phase_active": ctrl.phase_active,
                    "signal": ctrl.signal,
                    "boulevard_avg_speed": snapshot.boulevard_avg_speed,
                    "queues": queues_map,
                    "approach_signals": connector.read_approach_signals(ctrl.tls_id),
                    "roads": roads,
                }
                if idx == 0:
                    inter_payload["map_vehicles"] = map_vehicles
                publisher.publish(
                    TOPICS["intersection"],
                    sim_id,
                    envelope(
                        sim_id,
                        ctrl.intersection_id,
                        "intersection.state",
                        sim_time,
                        inter_payload,
                    ),
                )

            if controllers:
                publisher.publish(
                    LEGACY_TOPIC,
                    sim_id,
                    {
                        "run_id": sim_id,
                        "intersection_id": controllers[0].intersection_id,
                        "controller": mode,
                        "phase": controllers[0].label,
                        "t": sim_time,
                        "boulevard_avg_speed": snapshot.boulevard_avg_speed,
                        "roads": snapshot.roads_by_intersection.get(controllers[0].intersection_id, []),
                        "vehicles": snapshot.corridor_vehicles,
                    },
                    count_topic=False,
                )

            current_vehicle_ids = set()
            for veh in snapshot.corridor_vehicles:
                vehicle_id = veh["id"]
                current_vehicle_ids.add(vehicle_id)
                publisher.publish(
                    TOPICS["vehicle"],
                    sim_id,
                    envelope(
                        sim_id,
                        primary_intersection,
                        "vehicle.observation",
                        sim_time,
                        {
                            "vehicle_id": vehicle_id,
                            "edge": veh["edge"],
                            "position_m": veh["x"],
                            "position": veh["x"],
                            "speed_ms": veh["speed"],
                            "speed": veh["speed"],
                            "waiting_s": veh["wait"],
                            "waiting_time": veh["wait"],
                            "observation_type": "position",
                        },
                    ),
                )

            exited_ids = previous_vehicle_ids - current_vehicle_ids - snapshot.internal_vehicles
            for vehicle_id in sorted(exited_ids):
                publisher.publish(
                    TOPICS["vehicle"],
                    sim_id,
                    envelope(
                        sim_id,
                        primary_intersection,
                        "vehicle.observation",
                        sim_time,
                        {
                            "vehicle_id": vehicle_id,
                            "position_m": None,
                            "position": None,
                            "speed_ms": 0.0,
                            "speed": 0.0,
                            "waiting_s": 0.0,
                            "waiting_time": 0.0,
                            "observation_type": "exit",
                        },
                    ),
                )
            previous_vehicle_ids = current_vehicle_ids | (previous_vehicle_ids & snapshot.internal_vehicles)

            for ctrl, decision in step_decisions:
                publisher.publish(
                    TOPICS["decision"],
                    sim_id,
                    envelope(
                        sim_id,
                        ctrl.intersection_id,
                        "signal.decision",
                        sim_time,
                        {
                            "controller": mode,
                            "previous_phase": decision["from"],
                            "chosen_phase": decision["to"],
                            "from_phase": decision["from"],
                            "to_phase": decision["to"],
                            "pressures": decision["pressures"],
                            "green_duration": decision["green_duration"],
                        },
                    ),
                )

            sent += 1
            if sent % 600 == 0:
                print(f"  {sent} steps published")
            if args.delay:
                time.sleep(args.delay)

        end_time = connector.get_time()
        for vehicle_id in sorted(previous_vehicle_ids):
            publisher.publish(
                TOPICS["vehicle"],
                sim_id,
                envelope(
                    sim_id,
                    primary_intersection,
                    "vehicle.observation",
                    end_time,
                    {
                        "vehicle_id": vehicle_id,
                        "position_m": None,
                        "position": None,
                        "speed_ms": 0.0,
                        "speed": 0.0,
                        "waiting_s": 0.0,
                        "waiting_time": 0.0,
                        "observation_type": "exit",
                    },
                ),
            )
    except Exception as exc:
        final_type = "EN_ERREUR"
        final_status = "error"
        error_message = str(exc)
        raise
    finally:
        counts = publisher.topic_counts()
        counts[TOPICS["simulation"]] = counts.get(TOPICS["simulation"], 0) + 1
        end_t = connector.get_time() if connector._started else float(sent)
        publisher.publish(
            TOPICS["simulation"],
            sim_id,
            envelope(
                sim_id,
                primary_intersection,
                "simulation.finished",
                end_t,
                {
                    "type": final_type,
                    "status": final_status,
                    "controller": mode,
                    "scenario_id": scenario.id,
                    "seed": seed,
                    "steps_requested": max_steps,
                    "steps_completed": sent,
                    "topic_counts": counts,
                    "message": error_message or f"Simulation {final_status}",
                },
            ),
        )
        publisher.close()
        connector.close()

    all_decisions = [
        {"intersection_id": ctrl.intersection_id, **d}
        for ctrl in controllers
        for d in ctrl.decisions
    ]
    with open(f"decisions_{sim_id}.jsonl", "w", encoding="utf-8") as f:
        for d in all_decisions:
            f.write(json.dumps(d) + "\n")
    print(f"Done: {sent} steps published ({final_type}), phase changes={len(all_decisions)}")


def parse_args():
    p = argparse.ArgumentParser()
    p.add_argument("--scenario", default="casablanca_medium", help="scenario id or JSON path")
    p.add_argument("--cfg", help="optional .sumocfg override")
    p.add_argument("--seed", type=int, default=None, help="random seed override")
    p.add_argument("--steps", type=int, default=None, help="max simulated seconds")
    p.add_argument("--run-id", type=int, default=int(time.time()))
    p.add_argument("--controller", choices=["FIXED", "MAXPRESSURE"], default="FIXED")
    p.add_argument("--bootstrap", default=os.environ.get("KAFKA_BOOTSTRAP_SERVERS", "localhost:29092"))
    p.add_argument("--dry-run", help="write events to this JSONL file instead of Kafka")
    p.add_argument("--delay", type=float, default=0.0, help="seconds to wait between steps")
    p.add_argument("--stop-file", help="clean stop flag file")
    p.add_argument("--ready-file", help="marker file created once SUMO is ready")
    p.add_argument("--gui", action="store_true")
    return p.parse_args()


if __name__ == "__main__":
    run(parse_args())
