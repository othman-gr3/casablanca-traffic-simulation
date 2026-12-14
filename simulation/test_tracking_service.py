import unittest

from tracking_service import TrackingState, build_vehicle_indicator, flow_window_start


class TrackingServiceTests(unittest.TestCase):
    def test_build_vehicle_indicator_counts_stops_wait_and_travel_time(self):
        observations = [
            {"t": 10, "observation_type": "position", "position": 100, "speed": 12, "waiting_time": 0},
            {"t": 11, "observation_type": "position", "position": 120, "speed": 0, "waiting_time": 1},
            {"t": 12, "observation_type": "position", "position": 140, "speed": 0, "waiting_time": 2},
            {"t": 13, "observation_type": "exit", "position": None, "speed": 0, "waiting_time": 0},
        ]
        indicator = build_vehicle_indicator(1, "veh.1", observations)
        self.assertEqual(indicator["travel_time"], 3)
        self.assertEqual(indicator["stops"], 1)
        self.assertEqual(indicator["approach_wait"], 2)
        self.assertEqual(indicator["waiting_time"], 2)
        self.assertTrue(indicator["waited_at_intersection"])

    def test_waiting_time_uses_elapsed_simulated_seconds_not_sum_of_cumulative_samples(self):
        observations = [
            {"t": 0, "observation_type": "position", "position": 100, "speed": 0, "waiting_time": 1},
            {"t": 2, "observation_type": "position", "position": 100, "speed": 0, "waiting_time": 2},
            {"t": 5, "observation_type": "exit", "position": None, "speed": 0, "waiting_time": 0},
        ]
        indicator = build_vehicle_indicator(1, "veh.2", observations)
        self.assertEqual(indicator["waiting_time"], 5)
        self.assertEqual(indicator["approach_wait"], 5)

    def test_exit_observation_finalizes_vehicle_once(self):
        state = TrackingState()
        state.apply({
            "event_type": "vehicle.observation", "run_id": 7, "vehicle_id": "veh.1",
            "observation_type": "position", "t": 10, "position": 100, "speed": 12,
            "waiting_time": 0,
        })
        first = state.apply({
            "event_type": "vehicle.observation", "run_id": 7, "vehicle_id": "veh.1",
            "observation_type": "exit", "t": 61, "position": None, "speed": 0,
            "waiting_time": 0,
        })
        duplicate = state.apply({
            "event_type": "vehicle.observation", "run_id": 7, "vehicle_id": "veh.1",
            "observation_type": "exit", "t": 61, "position": None, "speed": 0,
            "waiting_time": 0,
        })
        self.assertEqual(len(first), 2)
        self.assertEqual(first[0]["kind"], "vehicle")
        self.assertEqual(first[1]["kind"], "flow")
        self.assertEqual(first[1]["completed_vehicles"], 1)
        self.assertEqual(duplicate, [])

    def test_flow_window_boundaries_are_tumbling_and_include_last_second(self):
        self.assertEqual(flow_window_start(59), 0)
        self.assertEqual(flow_window_start(60), 60)
        self.assertEqual(flow_window_start(119), 60)
        self.assertEqual(flow_window_start(120), 120)

    def test_segment_approach_and_rf14_downstream_profiles_are_emitted_idempotently(self):
        state = TrackingState(stop_line=177.6)
        state.apply({"event_type": "simulation.started", "simulation_id": 9, "scenario_id": "casablanca_medium", "sim_time": 0})

        # Vehicle A waited upstream then drove downstream
        for t, pos, spd in [(5, 150.0, 0.0), (6, 150.0, 0.0), (20, 190.0, 8.0), (30, 215.0, 10.0)]:
            obs = {
                "event_type": "vehicle.observation", "simulation_id": 9, "vehicle_id": "A",
                "edge": "250426641#3" if pos > 177.6 else "250426641#1",
                "sim_time": t, "position_m": pos, "speed_ms": spd, "waiting_s": 1.0 if spd == 0 else 0.0,
                "observation_type": "position",
            }
            state.apply(obs)
            state.apply(obs)  # duplicate redelivery must not corrupt calculations

        # Vehicle B did not wait upstream
        for t, pos, spd in [(10, 150.0, 12.0), (20, 190.0, 13.0)]:
            state.apply({
                "event_type": "vehicle.observation", "simulation_id": 9, "vehicle_id": "B",
                "edge": "250426641#3" if pos > 177.6 else "250426641#1",
                "sim_time": t, "position_m": pos, "speed_ms": spd, "waiting_s": 0.0,
                "observation_type": "position",
            })

        state.apply({
            "event_type": "intersection.state", "simulation_id": 9, "intersection_id": "I1", "sim_time": 10,
            "roads": [{"road": "250426641#1", "queue": 3, "avg_wait": 4.0, "max_wait": 7.0}],
        })
        state.apply({"event_type": "vehicle.observation", "simulation_id": 9, "vehicle_id": "A", "sim_time": 35, "observation_type": "exit"})
        state.apply({"event_type": "vehicle.observation", "simulation_id": 9, "vehicle_id": "B", "sim_time": 25, "observation_type": "exit"})

        finished_events = state.apply({"event_type": "simulation.finished", "simulation_id": 9, "sim_time": 60})
        natures = {
            (e["scope"], e["target_id"], e["nature"]): e
            for e in finished_events
            if e.get("event_type") == "vehicle.indicators"
        }

        self.assertIn(("segment", "250426641#1", "mean_speed"), natures)
        self.assertIn(("segment", "250426641#3", "mean_speed"), natures)
        self.assertEqual(natures[("approach", "250426641#1", "queue_length")]["value"], 3.0)
        self.assertEqual(natures[("approach", "250426641#1", "mean_wait")]["value"], 4.0)
        self.assertEqual(natures[("approach", "250426641#1", "max_wait")]["value"], 7.0)
        self.assertIn(("boulevard", "waited", "downstream_speed_profile"), natures)
        self.assertIn(("boulevard", "not_waited", "downstream_speed_profile"), natures)
        self.assertEqual(natures[("boulevard", "waited", "downstream_speed_profile")]["value"], 9.0)
        self.assertEqual(natures[("boulevard", "not_waited", "downstream_speed_profile")]["value"], 13.0)

    def test_duplicate_observation_does_not_bias_segment_speed(self):
        state = TrackingState()
        event = {
            "event_type": "vehicle.observation", "simulation_id": 10, "vehicle_id": "A",
            "edge": "road-1", "sim_time": 1, "position_m": 10, "speed_ms": 2,
            "observation_type": "position",
        }
        state.apply(event)
        state.apply(event)
        state.apply({**event, "sim_time": 2, "speed_ms": 10})
        indicators = state.apply({"event_type": "simulation.finished", "simulation_id": 10, "sim_time": 3})
        segment = next(i for i in indicators if i["nature"] == "mean_speed")
        self.assertEqual(segment["value"], 6.0)

    def test_finish_waits_for_expected_out_of_order_topic_messages_and_cleans_state(self):
        state = TrackingState()
        state.apply({
            "event_type": "vehicle.observation", "simulation_id": 11, "vehicle_id": "A",
            "edge": "road-1", "sim_time": 1, "position_m": 100, "speed_ms": 0,
            "observation_type": "position",
        })
        finish = {
            "event_type": "simulation.finished", "simulation_id": 11, "sim_time": 3,
            "topic_counts": {"vehicle.observations": 2, "intersection.state": 1},
        }
        self.assertEqual(state.apply(finish), [])
        self.assertIn((11, "A"), state.observations)

        state.apply({
            "event_type": "intersection.state", "simulation_id": 11, "intersection_id": "I1",
            "sim_time": 2, "roads": [],
        })
        indicators = state.apply({
            "event_type": "vehicle.observation", "simulation_id": 11, "vehicle_id": "A",
            "edge": "road-1", "sim_time": 3, "position_m": 101, "speed_ms": 1,
            "observation_type": "position",
        })
        self.assertTrue(indicators)
        completion = next(event for event in indicators if event["event_type"] == "tracking.completed")
        unique_indicator_keys = {
            event["idempotency_key"]
            for event in indicators
            if event.get("event_type") == "vehicle.indicators"
        }
        self.assertEqual(completion["indicator_count"], len(unique_indicator_keys))
        self.assertNotIn((11, "A"), state.observations)
        self.assertFalse(any(key[0] == 11 for key in state.flow_counts))


if __name__ == "__main__":
    unittest.main()
