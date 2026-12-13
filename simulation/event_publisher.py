"""Non-blocking event publisher with bounded in-memory buffer and per-topic counters."""
from collections import Counter
import json
import os
import queue
import threading

TOPICS = {
    "simulation": "simulation.events",
    "vehicle": "vehicle.observations",
    "intersection": "intersection.state",
    "decision": "signal.decisions",
}
LEGACY_TOPIC = "traffic.metrics"

TOPIC_FILE_SUFFIX = {
    "simulation.events": "simulation_events",
    "vehicle.observations": "vehicle_observations",
    "intersection.state": "intersection_state",
    "signal.decisions": "signal_decisions",
}


class DryRunSink:
    """Write events to a combined JSONL file and per-topic JSONL files."""

    def __init__(self, path: str):
        self.f = open(path, "w", encoding="utf-8")
        base, ext = os.path.splitext(path)
        ext = ext or ".jsonl"
        self.topic_files = {
            topic: open(f"{base}.{TOPIC_FILE_SUFFIX[topic]}{ext}", "w", encoding="utf-8")
            for topic in TOPICS.values()
        }

    def send(self, topic: str, key: str | int, value: dict) -> None:
        line = json.dumps(value) + "\n"
        self.f.write(line)
        if topic in self.topic_files:
            self.topic_files[topic].write(line)

    def flush(self) -> None:
        self.f.flush()
        for f in self.topic_files.values():
            f.flush()

    def close(self) -> None:
        self.flush()
        self.f.close()
        for f in self.topic_files.values():
            f.close()


class KafkaSink:
    """Thin KafkaProducer wrapper using simulation_id as partition key."""

    def __init__(self, bootstrap_servers: str):
        from kafka import KafkaProducer

        self.producer = KafkaProducer(
            bootstrap_servers=bootstrap_servers,
            key_serializer=lambda k: str(k).encode("utf-8"),
            value_serializer=lambda v: json.dumps(v).encode("utf-8"),
            linger_ms=5,
            acks=1,
            request_timeout_ms=5000,
        )

    def send(self, topic: str, key: str | int, value: dict) -> None:
        self.producer.send(topic, key=key, value=value)

    def flush(self) -> None:
        self.producer.flush(timeout=5)

    def close(self) -> None:
        self.flush()
        self.producer.close(timeout=5)


class EventPublisher:
    """Async non-blocking publisher backed by a bounded queue and dedicated worker thread."""

    def __init__(self, sink, max_queue_size: int = 20000):
        self._sink = sink
        self._queue: queue.Queue = queue.Queue(maxsize=max_queue_size)
        self._stop_sentinel = object()
        self._counts: Counter[str] = Counter()
        self._dropped: Counter[str] = Counter()
        self._lock = threading.Lock()
        self._worker = threading.Thread(target=self._run, name="event-publisher", daemon=True)
        self._worker.start()

    def publish(self, topic: str, simulation_id: int | str, payload: dict, count_topic: bool = True) -> bool:
        """Enqueue an event without blocking the simulation loop; returns False if buffer is full."""
        if count_topic:
            with self._lock:
                self._counts[topic] += 1
        try:
            self._queue.put_nowait((topic, str(simulation_id), payload))
            return True
        except queue.Full:
            with self._lock:
                self._dropped[topic] += 1
            return False

    def topic_counts(self) -> dict[str, int]:
        """Return counts of events queued per split topic (including final simulation event if already queued)."""
        with self._lock:
            return {topic: self._counts.get(topic, 0) for topic in TOPICS.values()}

    def dropped_counts(self) -> dict[str, int]:
        with self._lock:
            return dict(self._dropped)

    def _run(self) -> None:
        while True:
            item = self._queue.get()
            if item is self._stop_sentinel:
                self._queue.task_done()
                break
            topic, key, payload = item
            try:
                self._sink.send(topic, key, payload)
            except Exception:
                # Never crash the publisher thread or block SUMO; loss detection catches dropped events.
                with self._lock:
                    self._dropped[topic] += 1
            finally:
                self._queue.task_done()

    def close(self, timeout_s: float = 10.0) -> None:
        self._queue.put(self._stop_sentinel)
        self._worker.join(timeout=timeout_s)
        self._sink.close()
