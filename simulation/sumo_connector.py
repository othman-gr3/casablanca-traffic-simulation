"""Exclusive TraCI adapter (ConnecteurSUMO) isolating SUMO calls from regulation and publishing."""
from dataclasses import dataclass
import os
import sys

if "SUMO_HOME" in os.environ:
    tools_dir = os.path.join(os.environ["SUMO_HOME"], "tools")
    if tools_dir not in sys.path:
        sys.path.append(tools_dir)

import traci  # noqa: E402

from scenario_loader import IntersectionConfig, ScenarioConfig
from signal_control import Movement, build_phase_movements, extract_green_phases


@dataclass(frozen=True)
class StepSnapshot:
    """Immutable state snapshot read from SUMO before controller decisions."""

    sim_time: float
    queues_by_lane: dict[str, int]
    roads_by_intersection: dict[str, list[dict]]
    corridor_vehicles: list[dict]
    internal_vehicles: set[str]
    boulevard_avg_speed: float | None


class SumoConnector:
    """Single point of access to SUMO/TraCI for a simulation run."""

    def __init__(self):
        self._started = False
        self._corridor_edges: list[str] = []
        self._segment_offsets: dict[str, float] = {}
        self._segment_ranges: list[tuple[str, float, float]] = []
        self._tls_edge_indices: dict[str, dict[str, list[int]]] = {}

    def start(self, scenario: ScenarioConfig, seed: int, gui: bool = False, cfg_override: str | None = None) -> None:
        binary = "sumo-gui" if gui else "sumo"
        if cfg_override:
            cmd = [binary, "-c", cfg_override]
        else:
            cmd = [
                binary,
                "-n", scenario.net_file,
                "-r", scenario.route_file,
                "--begin", "0",
                "--end", str(scenario.duree_simulee),
            ]
        cmd += [
            "--seed", str(seed),
            "--step-length", "1",
            "--no-step-log", "true",
            "--start",
            "--quit-on-end",
        ]
        traci.start(cmd)
        self._started = True

        self._corridor_edges = [seg.edge_id for seg in scenario.troncons]
        self._segment_offsets = {}
        self._segment_ranges = []
        running_offset = 0.0
        for seg in scenario.troncons:
            length = traci.lane.getLength(f"{seg.edge_id}_0")
            self._segment_offsets[seg.edge_id] = seg.abscisse_debut if seg.abscisse_debut is not None else running_offset
            start = self._segment_offsets[seg.edge_id]
            self._segment_ranges.append((seg.edge_id, start, start + length))
            running_offset = start + length

    def load_intersection_topology(
        self, intersection: IntersectionConfig
    ) -> tuple[list[str], list[list[Movement]], list[str]]:
        """Read green phases, controlled lane movements, and controlled incoming lanes for one intersection."""
        logic = traci.trafficlight.getAllProgramLogics(intersection.tls_id)[0]
        greens = extract_green_phases([p.state for p in logic.phases])
        links = traci.trafficlight.getControlledLinks(intersection.tls_id)
        edge_indices: dict[str, list[int]] = {}
        for idx, group in enumerate(links):
            for (lane_in, _lane_out, _via) in group:
                edge = lane_in.rsplit("_", 1)[0]
                edge_indices.setdefault(edge, []).append(idx)
        self._tls_edge_indices[intersection.tls_id] = edge_indices
        movements = build_phase_movements(greens, links, exit_edges=intersection.exit_edges)
        lanes = sorted({
            lane
            for phase_moves in movements
            for m in phase_moves
            for lane in ((m.lane_in, m.lane_out) if m.lane_out else (m.lane_in,))
        })
        return greens, movements, lanes

    def get_time(self) -> float:
        return float(traci.simulation.getTime())

    def has_pending_vehicles(self) -> bool:
        return traci.simulation.getMinExpectedNumber() > 0

    def read_step_state(self, scenario: ScenarioConfig, monitored_lanes: list[str]) -> StepSnapshot:
        """Read queues, approach metrics, and corridor vehicle state at the current simulated second."""
        sim_time = self.get_time()
        queues_by_lane = {
            lane: int(traci.lane.getLastStepHaltingNumber(lane))
            for lane in monitored_lanes
        }

        roads_by_intersection: dict[str, list[dict]] = {}
        for inter in scenario.intersections:
            approach_edges = [a.edge_id for a in inter.approches]
            if not approach_edges:
                seen = []
                for lane in traci.trafficlight.getControlledLanes(inter.tls_id):
                    edge = lane.rsplit("_", 1)[0]
                    if edge not in seen:
                        seen.append(edge)
                approach_edges = seen
            roads_by_intersection[inter.id] = [self._road_metrics(edge) for edge in approach_edges]

        corridor_vehicles = []
        corridor_ids = set()
        for edge in self._corridor_edges:
            offset = self._segment_offsets[edge]
            for veh_id in traci.edge.getLastStepVehicleIDs(edge):
                lane_pos = float(traci.vehicle.getLanePosition(veh_id))
                corridor_ids.add(veh_id)
                corridor_vehicles.append({
                    "id": veh_id,
                    "edge": edge,
                    "x": round(offset + lane_pos, 2),
                    "speed": round(float(traci.vehicle.getSpeed(veh_id)), 2),
                    "wait": round(float(traci.vehicle.getWaitingTime(veh_id)), 2),
                })

        internal_vehicles = {
            veh_id
            for veh_id in traci.vehicle.getIDList()
            if veh_id not in corridor_ids and traci.vehicle.getRoadID(veh_id).startswith(":")
        }

        boulevard_avg_speed = (
            round(sum(v["speed"] for v in corridor_vehicles) / len(corridor_vehicles), 2)
            if corridor_vehicles
            else None
        )

        return StepSnapshot(
            sim_time=sim_time,
            queues_by_lane=queues_by_lane,
            roads_by_intersection=roads_by_intersection,
            corridor_vehicles=corridor_vehicles,
            internal_vehicles=internal_vehicles,
            boulevard_avg_speed=boulevard_avg_speed,
        )

    def set_signal_state(self, tls_id: str, state: str) -> None:
        traci.trafficlight.setRedYellowGreenState(tls_id, state)

    def step(self) -> float:
        traci.simulationStep()
        return self.get_time()

    def read_map_vehicles(self) -> list[dict]:
        """Return geo-referenced vehicle markers for live browser map visualization."""
        vehicles = []
        for veh_id in traci.vehicle.getIDList():
            x, y = traci.vehicle.getPosition(veh_id)
            lon, lat = traci.simulation.convertGeo(x, y)
            vehicles.append({
                "id": veh_id,
                "lat": round(float(lat), 6),
                "lon": round(float(lon), 6),
                "speed": round(float(traci.vehicle.getSpeed(veh_id)), 2),
                "wait": round(float(traci.vehicle.getWaitingTime(veh_id)), 1),
                "angle": round(float(traci.vehicle.getAngle(veh_id)), 1),
            })
        return vehicles

    def read_approach_signals(self, tls_id: str) -> dict[str, str]:
        """Return VERT/JAUNE/ROUGE signal per incoming edge for the given traffic light."""
        state = traci.trafficlight.getRedYellowGreenState(tls_id)
        edge_map = self._tls_edge_indices.get(tls_id, {})
        result: dict[str, str] = {}
        for edge, indices in edge_map.items():
            chars = [state[i] for i in indices if i < len(state)]
            if any(c in ("G", "g") for c in chars):
                result[edge] = "VERT"
            elif any(c in ("y", "Y") for c in chars):
                result[edge] = "JAUNE"
            else:
                result[edge] = "ROUGE"
        return result

    def close(self) -> None:
        if self._started:
            try:
                traci.close()
            finally:
                self._started = False

    @staticmethod
    def _road_metrics(edge: str) -> dict:
        vehicles = traci.edge.getLastStepVehicleIDs(edge)
        waits = [float(traci.vehicle.getWaitingTime(v)) for v in vehicles]
        return {
            "road": edge,
            "queue": int(traci.edge.getLastStepHaltingNumber(edge)),
            "n_vehicles": len(vehicles),
            "avg_speed": round(float(traci.edge.getLastStepMeanSpeed(edge)), 2),
            "min_wait": min(waits) if waits else None,
            "avg_wait": round(sum(waits) / len(waits), 2) if waits else None,
            "max_wait": max(waits) if waits else None,
        }
