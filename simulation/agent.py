"""Backward-compatible wrapper exposing MaxPressureAgent over SignalStateMachine."""
import traci

from signal_control import (
    MaxPressureController,
    SignalStateMachine,
    build_phase_movements,
    extract_green_phases,
)


class MaxPressureAgent:
    """Thin TraCI-backed wrapper around MaxPressureController for standalone scripts like monitor.py."""

    def __init__(self, tls_id, min_green=10, yellow=3, all_red=2, exit_edges=()):
        self.tls = tls_id
        logic = traci.trafficlight.getAllProgramLogics(tls_id)[0]
        greens = extract_green_phases([p.state for p in logic.phases])
        links = traci.trafficlight.getControlledLinks(tls_id)
        movements = build_phase_movements(greens, links, exit_edges=exit_edges)
        sm = SignalStateMachine(greens, vert_min=min_green, jaune=yellow, tout_rouge=all_red)
        self._controller = MaxPressureController("I1", tls_id, sm, movements)
        self._lanes = sorted({
            lane
            for phase_moves in movements
            for m in phase_moves
            for lane in ((m.lane_in, m.lane_out) if m.lane_out else (m.lane_in,))
        })
        traci.trafficlight.setRedYellowGreenState(tls_id, sm.current_sumo_state)

    @property
    def label(self):
        return self._controller.label

    @property
    def decisions(self):
        return self._controller.decisions

    def decide(self, t):
        queues = {lane: traci.lane.getLastStepHaltingNumber(lane) for lane in self._lanes}
        state, _ = self._controller.decide(t, queues)
        traci.trafficlight.setRedYellowGreenState(self.tls, state)
