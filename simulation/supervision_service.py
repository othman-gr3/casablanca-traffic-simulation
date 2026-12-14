"""Threshold-based corridor supervision for Kafka traffic events."""
import argparse
import json
import logging
import time
from collections import defaultdict

TOPIC_INTERSECTION = "intersection.state"
TOPIC_DECISIONS = "signal.decisions"
TOPIC_ALERTS = "supervision.alerts"
WINDOW_SECONDS = 60
SPEED_THRESHOLD = 5.0
DECISION_THRESHOLD = 4


class SupervisionState:
    """Track rolling signal activity and emit one alert per threshold crossing."""

    def __init__(self):
        self.decisions = defaultdict(set)
        self.latest_time = {}
        self.last_phase = {}
        self.speed_is_low = set()
        self.activity_is_high = set()

    def apply(self, event):
        event_type = event.get("event_type")
        if event_type not in ("intersection.state", "signal.decision"):
            return []

        run_id = event.get("run_id")
        intersection_id = event.get("intersection_id")
        t = event.get("t")
        if run_id is None or intersection_id is None or t is None:
            return []
        key = (run_id, intersection_id)
        alerts = []

        if event_type == "intersection.state":
            self._refresh_window(key, float(t))
            phase = event.get("phase")
            previous_phase = self.last_phase.get(key)
            self.last_phase[key] = phase
            if phase is not None and previous_phase is not None and phase != previous_phase:
                alerts.extend(self._record_activity(event, key))
            speed = event.get("boulevard_avg_speed")
            low_now = speed is not None and float(speed) < SPEED_THRESHOLD
            if low_now and key not in self.speed_is_low:
                alerts.append(self._alert(
                    event, "LOW_BOULEVARD_SPEED", "CRITICAL",
                    f"Boulevard mean speed is below {SPEED_THRESHOLD:g} m/s ({float(speed):g} m/s).",
                ))
            if low_now:
                self.speed_is_low.add(key)
            else:
                self.speed_is_low.discard(key)

        if event_type == "signal.decision":
            if event.get("controller") == "MAXPRESSURE" or (
                event.get("from_phase") is not None and event.get("to_phase") is not None
            ):
                alerts.extend(self._record_activity(event, key))
        return alerts

    def _record_activity(self, event, key):
        t = float(event["t"])
        latest = self._refresh_window(key, t)
        activity = self.decisions[key]
        if t >= latest - WINDOW_SECONDS:
            activity.add(t)
        high_now = len(activity) >= DECISION_THRESHOLD
        if high_now and key not in self.activity_is_high:
            alert = self._alert(
                {**event, "t": latest}, "FREQUENT_PHASE_CHANGES", "WARNING",
                f"{len(activity)} Max-Pressure decisions or phase changes occurred within {WINDOW_SECONDS} seconds.",
            )
            self.activity_is_high.add(key)
            return [alert]
        return []

    def _refresh_window(self, key, t):
        latest = max(t, self.latest_time.get(key, t))
        self.latest_time[key] = latest
        cutoff = latest - WINDOW_SECONDS
        self.decisions[key] = {
            activity_time for activity_time in self.decisions[key]
            if activity_time >= cutoff
        }
        if len(self.decisions[key]) < DECISION_THRESHOLD:
            self.activity_is_high.discard(key)
        return latest

    @staticmethod
    def _alert(source, alert_type, severity, message):
        run_id = source["run_id"]
        intersection_id = source["intersection_id"]
        t = source["t"]
        return {
            "schema_version": 1,
            "event_type": "supervision.alert",
            "run_id": run_id,
            "intersection_id": intersection_id,
            "t": t,
            "severity": severity,
            "alert_type": alert_type,
            "message": message,
            "idempotency_key": f"{run_id}:{intersection_id}:{alert_type}:{t}",
        }


class KafkaSupervisionService:
    def __init__(self, bootstrap):
        from kafka import KafkaConsumer, KafkaProducer
        self.consumer = KafkaConsumer(
            TOPIC_INTERSECTION,
            TOPIC_DECISIONS,
            bootstrap_servers=bootstrap,
            auto_offset_reset="earliest",
            enable_auto_commit=False,
            group_id="corridor-supervision",
            value_deserializer=lambda value: json.loads(value.decode("utf-8")),
        )
        self.producer = KafkaProducer(
            bootstrap_servers=bootstrap,
            key_serializer=lambda key: str(key).encode("utf-8"),
            value_serializer=lambda value: json.dumps(value).encode("utf-8"),
            linger_ms=5,
        )

    def run(self):
        state = SupervisionState()
        logging.info("Supervision service consuming traffic events")
        try:
            for record in self.consumer:
                for alert in state.apply(record.value):
                    self.producer.send(
                        TOPIC_ALERTS,
                        key=alert["intersection_id"],
                        value=alert,
                    ).get(timeout=10)
                self.consumer.commit()
        except KeyboardInterrupt:
            logging.info("Stopping supervision service")
        finally:
            self.producer.flush()
            self.producer.close()
            self.consumer.close()


def main():
    parser = argparse.ArgumentParser(description="Publish corridor threshold alerts")
    parser.add_argument("--bootstrap", default="localhost:29092")
    parser.add_argument("--log-level", default="INFO")
    args = parser.parse_args()
    logging.basicConfig(level=getattr(logging, args.log_level.upper(), logging.INFO))
    while True:
        try:
            KafkaSupervisionService(args.bootstrap).run()
            return
        except Exception:
            logging.exception("Supervision service failed; retrying in 5 seconds")
            time.sleep(5)


if __name__ == "__main__":
    main()
