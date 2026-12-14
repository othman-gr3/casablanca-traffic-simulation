"""Shared signal safety state machine and traffic-light controllers (Strategy pattern)."""
from abc import ABC, abstractmethod
from dataclasses import dataclass

SIGNAL_VERT = "VERT"
SIGNAL_JAUNE = "JAUNE"
SIGNAL_TOUT_ROUGE = "TOUT_ROUGE"

LEGACY_STAGE = {
    SIGNAL_VERT: "green",
    SIGNAL_JAUNE: "yellow",
    SIGNAL_TOUT_ROUGE: "allred",
}


@dataclass(frozen=True)
class Movement:
    """Directed traffic movement from an incoming lane to an outgoing lane."""

    lane_in: str
    lane_out: str | None
    is_exit: bool = False
    weight: float = 1.0  # SUMO G is protected; g is permissive.


class SignalStateMachine:
    """Shared VERT -> JAUNE -> TOUT_ROUGE -> VERT(next) safety state machine."""

    def __init__(self, green_states: list[str], vert_min: int = 10, jaune: int = 3, tout_rouge: int = 2):
        if not green_states:
            raise ValueError("green_states must contain at least one green phase")
        self.green_states = list(green_states)
        self.n_links = len(self.green_states[0])
        self.vert_min = vert_min
        self.jaune = jaune
        self.tout_rouge = tout_rouge

        self.phase_active = 0
        self.next_phase = 0
        self.signal = SIGNAL_VERT
        self.elapsed = 0
        self.green_started_at = 0.0

    @property
    def legacy_label(self) -> str:
        return f"{LEGACY_STAGE[self.signal]}:{self.phase_active}"

    @property
    def current_sumo_state(self) -> str:
        base = self.green_states[self.phase_active]
        if self.signal == SIGNAL_VERT:
            return base
        if self.signal == SIGNAL_JAUNE:
            return base.replace("G", "y").replace("g", "y")
        return "r" * self.n_links

    def can_switch(self) -> bool:
        return self.signal == SIGNAL_VERT and self.elapsed >= self.vert_min

    def step(self, sim_time: float, requested_phase: int | None = None, pressures: list[float] | None = None) -> tuple[str, dict | None]:
        """Advance one 1-second tick, enforce safety durations, and return (SUMO state, decision|None)."""
        decision = None
        if self.signal == SIGNAL_VERT:
            if (
                requested_phase is not None
                and requested_phase != self.phase_active
                and self.elapsed >= self.vert_min
            ):
                decision = {
                    "t": sim_time,
                    "from": self.phase_active,
                    "to": requested_phase,
                    "pressures": list(pressures) if pressures is not None else [],
                    "green_duration": sim_time - self.green_started_at,
                }
                self.next_phase = requested_phase
                self.signal = SIGNAL_JAUNE
                self.elapsed = 0
        elif self.signal == SIGNAL_JAUNE:
            if self.elapsed >= self.jaune:
                self.signal = SIGNAL_TOUT_ROUGE
                self.elapsed = 0
        elif self.signal == SIGNAL_TOUT_ROUGE:
            if self.elapsed >= self.tout_rouge:
                self.phase_active = self.next_phase
                self.signal = SIGNAL_VERT
                self.elapsed = 0
                self.green_started_at = sim_time

        sumo_state = self.current_sumo_state
        self.elapsed += 1
        return sumo_state, decision


class TrafficController(ABC):
    """Abstract signal controller (ControleurFeu) sharing SignalStateMachine."""

    def __init__(self, intersection_id: str, tls_id: str, state_machine: SignalStateMachine):
        self.intersection_id = intersection_id
        self.tls_id = tls_id
        self.state_machine = state_machine
        self.decisions: list[dict] = []

    @property
    def phase_active(self) -> int:
        return self.state_machine.phase_active

    @property
    def signal(self) -> str:
        return self.state_machine.signal

    @property
    def label(self) -> str:
        return self.state_machine.legacy_label

    @abstractmethod
    def decide(self, sim_time: float, queues_by_lane: dict[str, int]) -> tuple[str, dict | None]:
        """Decide the SUMO signal string for sim_time and record any phase-change decision."""


class FixedPlanController(TrafficController):
    """Replays a fixed sequence of phase durations through the shared SignalStateMachine."""

    def __init__(
        self,
        intersection_id: str,
        tls_id: str,
        state_machine: SignalStateMachine,
        plan: list[tuple[int, int]],
    ):
        super().__init__(intersection_id, tls_id, state_machine)
        if not plan:
            n_phases = len(state_machine.green_states)
            plan = [(idx, 30) for idx in range(n_phases)]
        self.plan = plan
        self.plan_pos = 0

    def decide(self, sim_time: float, queues_by_lane: dict[str, int]) -> tuple[str, dict | None]:
        requested = None
        if self.state_machine.signal == SIGNAL_VERT and len(self.plan) > 1:
            _, duration_s = self.plan[self.plan_pos]
            if self.state_machine.elapsed >= max(duration_s, self.state_machine.vert_min):
                next_pos = (self.plan_pos + 1) % len(self.plan)
                requested = self.plan[next_pos][0]
                self.plan_pos = next_pos
        sumo_state, decision = self.state_machine.step(sim_time, requested_phase=requested)
        if decision is not None:
            self.decisions.append(decision)
        return sumo_state, decision


class MaxPressureController(TrafficController):
    """Varaiya (2013) Max-Pressure local agent using the shared SignalStateMachine."""

    def __init__(
        self,
        intersection_id: str,
        tls_id: str,
        state_machine: SignalStateMachine,
        phase_movements: list[list[Movement]],
        vert_max: int = 60,
    ):
        super().__init__(intersection_id, tls_id, state_machine)
        self.phase_movements = phase_movements
        if vert_max < state_machine.vert_min:
            raise ValueError("vert_max must be at least vert_min")
        self.vert_max = vert_max

    def compute_pressures(self, queues_by_lane: dict[str, int]) -> list[float]:
        """Compute P(p) = sum_m (q_in(m) - q_out(m)); exit lanes have q_out = 0."""
        pressures = []
        for movements in self.phase_movements:
            total = 0.0
            for movement in movements:
                q_in = queues_by_lane.get(movement.lane_in, 0)
                q_out = 0 if (movement.is_exit or not movement.lane_out) else queues_by_lane.get(movement.lane_out, 0)
                total += movement.weight * (q_in - q_out)
            pressures.append(total)
        return pressures

    def decide(self, sim_time: float, queues_by_lane: dict[str, int]) -> tuple[str, dict | None]:
        requested = None
        pressures = None
        # Do not re-evaluate during JAUNE or TOUT_ROUGE, nor before vert_min elapses.
        if self.state_machine.can_switch():
            pressures = self.compute_pressures(queues_by_lane)
            current = self.state_machine.phase_active
            requested = max(range(len(pressures)), key=lambda idx: (pressures[idx], idx == current))
            if requested == current and self.state_machine.elapsed >= self.vert_max and len(pressures) > 1:
                requested = max((idx for idx in range(len(pressures)) if idx != current), key=lambda idx: pressures[idx])
        sumo_state, decision = self.state_machine.step(sim_time, requested_phase=requested, pressures=pressures)
        if decision is not None:
            self.decisions.append(decision)
        return sumo_state, decision


def extract_green_phases(raw_phase_states: list[str]) -> list[str]:
    """Extract unique green phase strings in program order."""
    greens = []
    for state in raw_phase_states:
        if ("G" in state or "g" in state) and "y" not in state and state not in greens:
            greens.append(state)
    return greens


def build_phase_movements(
    green_states: list[str],
    controlled_links: list[tuple[tuple[str, str, str], ...]],
    exit_edges: set[str] | tuple[str, ...] = (),
) -> list[list[Movement]]:
    """Build per-phase movement lists from SUMO controlled links."""
    exits = set(exit_edges)
    result = []
    for state in green_states:
        unique_movements: dict[tuple[str, str | None], Movement] = {}
        for idx, ch in enumerate(state):
            if ch in "Gg":
                for (lane_in, lane_out, _via) in controlled_links[idx]:
                    out_edge = lane_out.rsplit("_", 1)[0] if lane_out else ""
                    movement = Movement(
                            lane_in=lane_in,
                            lane_out=lane_out,
                            is_exit=(not lane_out or out_edge in exits),
                            weight=1.0 if ch == "G" else 0.5,
                        )
                    key = (lane_in, lane_out)
                    existing = unique_movements.get(key)
                    if existing is None or movement.weight > existing.weight:
                        unique_movements[key] = movement
        result.append(list(unique_movements.values()))
    return result
