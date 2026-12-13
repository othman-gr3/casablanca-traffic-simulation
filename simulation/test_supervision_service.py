import unittest

from supervision_service import SupervisionState


def event(event_type, t, **fields):
    return {
        "schema_version": 1,
        "event_type": event_type,
        "run_id": 7,
        "intersection_id": "I1",
        "t": t,
        **fields,
    }


class SupervisionStateTests(unittest.TestCase):
    def setUp(self):
        self.state = SupervisionState()

    def test_low_speed_emits_one_alert_until_speed_recovers(self):
        low = event("intersection.state", 1, boulevard_avg_speed=4.99)
        alert = self.state.apply(low)
        self.assertEqual(len(alert), 1)
        self.assertEqual(alert[0]["event_type"], "supervision.alert")
        self.assertEqual(alert[0]["alert_type"], "LOW_BOULEVARD_SPEED")
        self.assertEqual(alert[0]["severity"], "CRITICAL")
        self.assertEqual(alert[0]["schema_version"], 1)
        self.assertEqual(
            set(alert[0]),
            {"schema_version", "event_type", "run_id", "intersection_id", "t",
             "severity", "alert_type", "message", "idempotency_key"},
        )
        self.assertEqual(self.state.apply(event("intersection.state", 2, boulevard_avg_speed=0)), [])
        self.assertEqual(self.state.apply(event("intersection.state", 3, boulevard_avg_speed=5)), [])
        self.assertEqual(len(self.state.apply(event("intersection.state", 4, boulevard_avg_speed=2))), 1)

    def test_high_activity_window_alerts_at_four_and_ages_old_events(self):
        for t in (1, 10, 20):
            self.assertEqual(self.state.apply(event("signal.decision", t, controller="MAXPRESSURE")), [])
        alert = self.state.apply(event("signal.decision", 30, controller="MAXPRESSURE"))
        self.assertEqual(len(alert), 1)
        self.assertEqual(alert[0]["alert_type"], "FREQUENT_PHASE_CHANGES")
        self.assertEqual(self.state.apply(event("signal.decision", 31, controller="MAXPRESSURE")), [])
        self.assertEqual(self.state.apply(event("signal.decision", 100, controller="MAXPRESSURE")), [])
        self.assertEqual(self.state.apply(event("signal.decision", 110, controller="MAXPRESSURE")), [])
        self.assertEqual(self.state.apply(event("signal.decision", 120, controller="MAXPRESSURE")), [])
        renewed = self.state.apply(event("signal.decision", 130, controller="MAXPRESSURE"))
        self.assertEqual(len(renewed), 1)
        self.assertNotEqual(alert[0]["idempotency_key"], renewed[0]["idempotency_key"])

    def test_exact_speed_boundary_and_unrelated_events_do_not_alert(self):
        self.assertEqual(self.state.apply(event("intersection.state", 1, boulevard_avg_speed=5)), [])
        self.assertEqual(self.state.apply(event("vehicle.observation", 2, speed=0)), [])

    def test_intersection_phase_changes_are_counted_without_double_counting_decisions(self):
        self.assertEqual(self.state.apply(event("intersection.state", 1, phase="A")), [])
        self.assertEqual(self.state.apply(event("intersection.state", 10, phase="B")), [])
        self.assertEqual(self.state.apply(event("signal.decision", 10, controller="MAXPRESSURE")), [])
        self.assertEqual(self.state.apply(event("intersection.state", 20, phase="C")), [])
        self.assertEqual(self.state.apply(event("intersection.state", 30, phase="D")), [])
        alert = self.state.apply(event("intersection.state", 40, phase="E"))
        self.assertEqual(len(alert), 1)
        self.assertEqual(alert[0]["alert_type"], "FREQUENT_PHASE_CHANGES")

    def test_out_of_order_topic_delivery_deduplicates_activity_by_simulation_time(self):
        self.assertEqual(self.state.apply(event("intersection.state", 10, phase="A")), [])
        self.assertEqual(self.state.apply(event("intersection.state", 30, phase="B")), [])
        decision = event("signal.decision", 20, controller="MAXPRESSURE")
        self.assertEqual(self.state.apply(decision), [])
        self.assertEqual(self.state.apply(decision), [])
        self.assertEqual(self.state.apply(event("intersection.state", 40, phase="C")), [])
        alert = self.state.apply(event("intersection.state", 50, phase="D"))
        self.assertEqual(len(alert), 1)
        self.assertEqual(alert[0]["t"], 50)


if __name__ == "__main__":
    unittest.main()
