"""
Reads the events (from Kafka or from a dry-run file) and writes vehicle_events.jsonl
in the format that tracker.py expects. Used to check the pipeline end to end.

Usage:
    python kafka_to_jsonl.py                       (reads Kafka, stops after 5 s of silence)
    python kafka_to_jsonl.py --file events_dry.jsonl
"""
import argparse
import json

TOPIC = "traffic.metrics"


def from_file(path):
    with open(path) as f:
        for line in f:
            yield json.loads(line)


def from_kafka(servers):
    from kafka import KafkaConsumer
    consumer = KafkaConsumer(
        TOPIC,
        bootstrap_servers=servers,
        auto_offset_reset="earliest",
        enable_auto_commit=False,
        consumer_timeout_ms=5000,      # stop after 5 s without message
        value_deserializer=lambda b: json.loads(b.decode()),
    )
    for msg in consumer:
        yield msg.value


def convert(events, out_path, run_id=None):
    n = 0
    with open(out_path, "w") as out:
        for ev in events:
            if run_id is not None and ev["run_id"] != run_id:
                continue
            for v in ev["vehicles"]:
                out.write(json.dumps({"t": ev["t"], "veh": v["id"], "x": v["x"],
                                      "speed": v["speed"], "wait": v["wait"]}) + "\n")
            n += 1
    print(f"{n} events converted -> {out_path}")


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--file", help="read a dry-run file instead of Kafka")
    p.add_argument("--bootstrap", default="localhost:9092")
    p.add_argument("--run-id", type=int, help="keep only this run")
    p.add_argument("--out", default="vehicle_events.jsonl")
    a = p.parse_args()
    source = from_file(a.file) if a.file else from_kafka(a.bootstrap)
    convert(source, a.out, a.run_id)