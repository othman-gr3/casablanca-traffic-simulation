import unittest

from scenario_loader import list_scenarios, load_scenario
from signal_control import (
    SIGNAL_JAUNE,
    SIGNAL_TOUT_ROUGE,
    SIGNAL_VERT,
    FixedPlanController,
    MaxPressureController,
    Movement,
    SignalStateMachine,
    build_phase_movements,
    extract_green_phases,
)


class SignalControlTests(unittest.TestCase):
    def test_state_machine_enforces_min_green_yellow_and_all_red_durations(self):
        sm = SignalStateMachine(["GGGrrr", "rrrGGG"], vert_min=10, jaune=3, tout_rouge=2)
        history = []
        for t in range(20):
            # Request switch every single second; state machine must wait until t=10.
            state, decision = sm.step(t, requested_phase=1)
            history.append((t, sm.signal, sm.phase_active, state, decision))

        self.assertEqual([h[1] for h in history[:10]], [SIGNAL_VERT] * 10)
        self.assertEqual([h[2] for h in history[:10]], [0] * 10)
        self.assertEqual([h[1] for h in history[10:13]], [SIGNAL_JAUNE] * 3)
        self.assertEqual([h[3] for h in history[10:13]], ["yyyrrr"] * 3)
        self.assertEqual([h[1] for h in history[13:15]], [SIGNAL_TOUT_ROUGE] * 2)
        self.assertEqual([h[3] for h in history[13:15]], ["rrrrrr"] * 2)
        self.assertEqual([h[1] for h in history[15:20]], [SIGNAL_VERT] * 5)
        self.assertEqual([h[2] for h in history[15:20]], [1] * 5)

        decisions = [h[4] for h in history if h[4] is not None]
        self.assertEqual(len(decisions), 1)
        self.assertEqual(decisions[0]["t"], 10)
        self.assertEqual(decisions[0]["from"], 0)
        self.assertEqual(decisions[0]["to"], 1)
        self.assertEqual(decisions[0]["green_duration"], 10.0)

    def test_max_pressure_ties_keep_current_phase_and_exit_lanes_have_zero_queue(self):
        sm = SignalStateMachine(["Grrr", "rGrr"], vert_min=10, jaune=3, tout_rouge=2)
        movements = [
            [Movement("in0_0", "exit_0", is_exit=True)],
            [Movement("in1_0", "out1_0", is_exit=False)],
        ]
        ctrl = MaxPressureController("I1", "tls1", sm, movements)

        # Even if exit_0 has queued vehicles in the map, exit_0 queue must count as 0.
        queues = {"in0_0": 5, "exit_0": 99, "in1_0": 5, "out1_0": 0}
        self.assertEqual(ctrl.compute_pressures(queues), [5.0, 5.0])

        # Advance 11 steps with tie: must stay in phase 0!
        for t in range(12):
            _, decision = ctrl.decide(t, queues)
            self.assertIsNone(decision)
        self.assertEqual(ctrl.phase_active, 0)
        self.assertEqual(ctrl.signal, SIGNAL_VERT)

        # Now phase 1 clearly has higher pressure -> switches immediately since >= vert_min.
        _, decision = ctrl.decide(12, {"in0_0": 1, "in1_0": 6, "out1_0": 0})
        self.assertIsNotNone(decision)
        self.assertEqual(decision["from"], 0)
        self.assertEqual(decision["to"], 1)
        self.assertEqual(decision["pressures"], [1.0, 6.0])

    def test_max_pressure_does_not_reevaluate_during_yellow_or_all_red(self):
        sm = SignalStateMachine(["Grr", "rGr"], vert_min=10, jaune=3, tout_rouge=2)
        movements = [[Movement("a_0", None, True)], [Movement("b_0", None, True)]]
        ctrl = MaxPressureController("I1", "tls1", sm, movements)

        for t in range(10):
            ctrl.decide(t, {"a_0": 0, "b_0": 5})
        _, d = ctrl.decide(10, {"a_0": 0, "b_0": 5})
        self.assertIsNotNone(d)
        self.assertEqual(ctrl.signal, SIGNAL_JAUNE)

        # Even if phase 0 suddenly gets huge queue during yellow/all-red, no re-evaluation happens.
        for t in range(11, 15):
            _, decision = ctrl.decide(t, {"a_0": 100, "b_0": 0})
            self.assertIsNone(decision)
        _, decision = ctrl.decide(15, {"a_0": 100, "b_0": 0})
        self.assertIsNone(decision)
        self.assertEqual(ctrl.signal, SIGNAL_VERT)
        self.assertEqual(ctrl.phase_active, 1)

    def test_fixed_plan_replays_durations_through_shared_state_machine(self):
        sm = SignalStateMachine(["Grr", "rGr"], vert_min=10, jaune=3, tout_rouge=2)
        ctrl = FixedPlanController("I1", "tls1", sm, [(0, 12), (1, 15)])

        signals = []
        for t in range(35):
            ctrl.decide(t, {})
            signals.append((t, ctrl.signal, ctrl.phase_active))

        # Phase 0 green for 12s (0..11), yellow 3s (12..14), all-red 2s (15..16), phase 1 green from 17..31 (15s), yellow 32..34
        self.assertEqual(signals[11], (11, SIGNAL_VERT, 0))
        self.assertEqual(signals[12], (12, SIGNAL_JAUNE, 0))
        self.assertEqual(signals[15], (15, SIGNAL_TOUT_ROUGE, 0))
        self.assertEqual(signals[17], (17, SIGNAL_VERT, 1))
        self.assertEqual(signals[31], (31, SIGNAL_VERT, 1))
        self.assertEqual(signals[32], (32, SIGNAL_JAUNE, 1))
        self.assertEqual(len(ctrl.decisions), 2)
        self.assertEqual(ctrl.decisions[0]["green_duration"], 12.0)
        self.assertEqual(ctrl.decisions[1]["green_duration"], 15.0)

    def test_extract_green_phases_and_build_movements(self):
        greens = extract_green_phases(["Gr", "yr", "rr", "rG", "ry", "rr"])
        self.assertEqual(greens, ["Gr", "rG"])
        links = [(("in0_0", "exit_0", ":0"),), (("in1_0", "out1_0", ":1"),)]
        movements = build_phase_movements(greens, links, exit_edges={"exit"})
        self.assertTrue(movements[0][0].is_exit)
        self.assertFalse(movements[1][0].is_exit)

    def test_duplicate_movement_prefers_protected_green_and_permissive_is_weighted(self):
        links = [(('in_0', 'out_0', ':a'),), (('in_0', 'out_0', ':b'),), (('side_0', 'exit_0', ':c'),)]
        movements = build_phase_movements(['Ggg'], links, exit_edges={'exit'})
        self.assertEqual(len(movements[0]), 2)
        self.assertEqual(movements[0][0].weight, 1.0)
        self.assertEqual(movements[0][1].weight, 0.5)
        ctrl = MaxPressureController('I1', 'tls', SignalStateMachine(['Ggg']), movements)
        self.assertEqual(ctrl.compute_pressures({'in_0': 4, 'side_0': 4}), [6.0])

    def test_max_green_forces_a_safe_alternate_phase(self):
        sm = SignalStateMachine(['Gr', 'rG'], vert_min=2, jaune=3, tout_rouge=2)
        ctrl = MaxPressureController('I1', 'tls', sm,
            [[Movement('busy', None, True)], [Movement('quiet', None, True)]], vert_max=5)
        for t in range(5):
            self.assertIsNone(ctrl.decide(t, {'busy': 10, 'quiet': 0})[1])
        _, decision = ctrl.decide(5, {'busy': 10, 'quiet': 0})
        self.assertEqual((decision['from'], decision['to']), (0, 1))
        self.assertEqual(sm.signal, SIGNAL_JAUNE)

    def test_scenario_loader_loads_casablanca_scenarios_in_sorted_intersection_order(self):
        scenarios = list_scenarios()
        ids = [s["id"] for s in scenarios]
        self.assertEqual(ids, ["casablanca_high", "casablanca_low", "casablanca_medium"])
        med = load_scenario("casablanca_medium")
        self.assertEqual(med.corridor_edges, ["250426641#0", "250426641#1", "250426641#3"])
        self.assertEqual(med.intersections[0].id, "I1")
        self.assertEqual(med.intersections[0].vert_min, 10)
        self.assertEqual(med.intersections[0].jaune, 3)
        self.assertEqual(med.intersections[0].tout_rouge, 2)


if __name__ == "__main__":
    unittest.main()
