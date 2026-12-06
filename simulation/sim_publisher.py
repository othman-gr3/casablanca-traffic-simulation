"""
Simulation service (stage 2): runs SUMO and publishes ONE event per simulated
second to the Kafka topic 'traffic.metrics'.

Usage:
    python sim_publisher.py --cfg casablanca.sumocfg --tls <id> --steps 3600
    python sim_publisher.py --cfg casablanca.sumocfg --tls <id> --steps 600 --dry-run events_dry.jsonl
"""
import argparse
import json
import os
import sys
import time

if "SUMO_HOME" in os.environ:
    sys.path.append(os.path.join(os.environ["SUMO_HOME"], "tools"))

import traci  # noqa: E402

from agent import MaxPressureAgent

TOPIC = "traffic.metrics"
CORRIDOR = ["250426641#0", "250426641#1", "250426641#3"]  # boulevard, in order


class DryRunProducer:
    """Same interface as the Kafka producer, but writes to a file (test without Kafka)."""
    def __init__(self, path):
        self.f = open(path, "w")

    def send(self, topic, key, value):
        self.f.write(json.dumps(value) + "\n")

    def flush(self):
        self.f.flush()

    def close(self):
        self.f.close()


class KafkaPublisher:
    def __init__(self, servers):
        from kafka import KafkaProducer
        self.p = KafkaProducer(
            bootstrap_servers=servers,
            key_serializer=lambda k: str(k).encode(),
            value_serializer=lambda v: json.dumps(v).encode(),
            linger_ms=5,
            bootstrap_timeout_ms=5000,
        )

    def send(self, topic, key, value):
        self.p.send(topic, key=key, value=value)   # asynchronous: the loop does not wait

    def flush(self):
        self.p.flush()

    def close(self):
        self.p.close()


def incoming_edges(tls_id):
    """Group the lanes controlled by the traffic light into incoming roads (edges)."""
    edges = []
    for lane in traci.trafficlight.getControlledLanes(tls_id):
        edge = lane.rsplit("_", 1)[0]
        if edge not in edges:
            edges.append(edge)
    return edges


def road_metrics(edge):
    """Queue, speed and waiting-time indicators of one incoming road."""
    vehicles = traci.edge.getLastStepVehicleIDs(edge)
    waits = [traci.vehicle.getWaitingTime(v) for v in vehicles]
    return {
        "road": edge,
        "queue": traci.edge.getLastStepHaltingNumber(edge),
        "n_vehicles": len(vehicles),
        "avg_speed": round(traci.edge.getLastStepMeanSpeed(edge), 2),
        "min_wait": min(waits) if waits else None,     # None = no data (empty road)
        "avg_wait": round(sum(waits) / len(waits), 2) if waits else None,
        "max_wait": max(waits) if waits else None,
    }


def build_event(args, t, roads, offsets, tls_id, agent):
    """One event = the state of the intersection and of the boulevard at second t."""
    vehicles = []
    for i, edge in enumerate(CORRIDOR):
        for v in traci.edge.getLastStepVehicleIDs(edge):
            vehicles.append({
                "id": v,
                "x": round(offsets[i] + traci.vehicle.getLanePosition(v), 1),
                "speed": round(traci.vehicle.getSpeed(v), 2),
                "wait": traci.vehicle.getWaitingTime(v),
            })
    blvd = round(sum(v["speed"] for v in vehicles) / len(vehicles), 2) if vehicles else None
    return {
        "run_id": args.run_id,
        "intersection_id": "I1",
        "controller": args.controller,
        "phase": agent.label if agent else f"program:{traci.trafficlight.getPhase(tls_id)}",
        "t": t,
        "boulevard_avg_speed": blvd,
        "roads": [road_metrics(r) for r in roads],
        "vehicles": vehicles,
    }


def run(args):
    if args.dry_run:
        producer = DryRunProducer(args.dry_run)
    else:
        try:
            producer = KafkaPublisher(args.bootstrap)
        except Exception as e:
            sys.exit(f"Cannot connect to Kafka at {args.bootstrap}: {e}\n"
                     "Is 'docker compose up -d' running?")

    binary = "sumo-gui" if args.gui else "sumo"
    traci.start([binary, "-c", args.cfg, "--start", "--quit-on-end"])
    tls_id = args.tls or traci.trafficlight.getIDList()[0]
    roads = incoming_edges(tls_id)
    lengths = [traci.lane.getLength(e + "_0") for e in CORRIDOR]
    offsets = [sum(lengths[:i]) for i in range(len(lengths))]
    agent = MaxPressureAgent(tls_id) if args.controller == "MAXPRESSURE" else None
    print(f"run_id={args.run_id} | controller {args.controller} | intersection {tls_id} | roads {roads}")

    sent = 0
    try:
        while sent < args.steps and traci.simulation.getMinExpectedNumber() > 0:
            if args.stop_file and os.path.exists(args.stop_file):
                print("Stop requested: ending the simulation cleanly")
                break
            if agent:
                agent.decide(traci.simulation.getTime())   # decision inside the loop (synchronous)
            traci.simulationStep()
            t = traci.simulation.getTime()
            producer.send(TOPIC, args.run_id, build_event(args, t, roads, offsets, tls_id, agent))
            sent += 1
            if sent % 600 == 0:
                print(f"  {sent} events published")
            if args.delay:
                time.sleep(args.delay)      # slow down to real time for a live dashboard
    finally:
        producer.flush()
        producer.close()
        traci.close()
    if agent:
        with open(f"decisions_{args.run_id}.jsonl", "w") as f:
            for d in agent.decisions:
                f.write(json.dumps(d) + "\n")
        print(f"Phase changes: {len(agent.decisions)} (saved in decisions_{args.run_id}.jsonl)")
    print(f"Done: {sent} events published to {'file ' + args.dry_run if args.dry_run else TOPIC}")


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--cfg", required=True)
    p.add_argument("--tls", help="traffic light id (default: first in the network)")
    p.add_argument("--steps", type=int, default=3600)
    p.add_argument("--run-id", type=int, default=int(time.time()))
    p.add_argument("--controller", choices=["FIXED", "MAXPRESSURE"], default="FIXED")
    p.add_argument("--bootstrap", default="localhost:9092")
    p.add_argument("--dry-run", help="write events to this file instead of Kafka")
    p.add_argument("--delay", type=float, default=0.0, help="seconds to wait between events")
    p.add_argument("--stop-file", help="the simulation stops cleanly when this file exists")
    p.add_argument("--gui", action="store_true")
    run(p.parse_args())