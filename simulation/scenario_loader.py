"""Load static boulevard and scenario descriptors from JSON files."""
from dataclasses import dataclass
import json
import math
import os
from pathlib import Path
import re
import xml.etree.ElementTree as ET

SCENARIOS_DIR = Path(__file__).resolve().parent / "scenarios"


@dataclass(frozen=True)
class SegmentConfig:
    """Ordered boulevard segment mapped to a SUMO edge."""

    edge_id: str
    abscisse_debut: float
    longueur_m: float


@dataclass(frozen=True)
class ApproachConfig:
    """Incoming approach to a signalized intersection."""

    id: str
    edge_id: str


@dataclass(frozen=True)
class FixedPlanStep:
    """One green phase and its configured duration in a fixed-time plan."""

    phase_index: int
    duration_s: int


@dataclass(frozen=True)
class IntersectionConfig:
    """Static intersection configuration loaded from a scenario file."""

    id: str
    tls_id: str
    stop_line_m: float
    vert_min: int
    vert_max: int
    jaune: int
    tout_rouge: int
    approches: tuple[ApproachConfig, ...]
    exit_edges: tuple[str, ...]
    fixed_plan: tuple[FixedPlanStep, ...]


@dataclass(frozen=True)
class ScenarioConfig:
    """Complete scenario configuration targeting a boulevard and network."""

    id: str
    nom: str
    reseau: str
    niveau_demande: str
    duree_simulee: int
    seed_default: int
    net_file: str
    route_file: str
    boulevard_nom: str
    troncons: tuple[SegmentConfig, ...]
    zone_amont_m: float
    zone_aval_m: float
    intersections: tuple[IntersectionConfig, ...]

    @property
    def corridor_edges(self) -> list[str]:
        return [t.edge_id for t in self.troncons]


def _resolve_path(base_dir: Path, path_str: str) -> str:
    candidate = Path(path_str)
    if candidate.is_absolute():
        return str(candidate)
    return str((base_dir / candidate).resolve())


def load_scenario(scenario_id: str, scenarios_dir: Path | str | None = None) -> ScenarioConfig:
    """Load and validate a scenario descriptor by id or file path."""
    base_dir = Path(scenarios_dir) if scenarios_dir else SCENARIOS_DIR
    path = Path(scenario_id) if scenario_id.endswith(".json") and os.path.exists(scenario_id) else base_dir / f"{scenario_id}.json"
    if not path.exists():
        raise FileNotFoundError(f"Unknown scenario '{scenario_id}' (expected {path})")

    with open(path, encoding="utf-8") as f:
        raw = json.load(f)

    scenario_dir = path.parent
    troncons = tuple(
        SegmentConfig(
            edge_id=s["edge_id"],
            abscisse_debut=float(s["abscisse_debut"]),
            longueur_m=float(s["longueur_m"]),
        )
        for s in raw["boulevard"]["troncons"]
    )
    intersections = tuple(
        sorted(
            (
                IntersectionConfig(
                    id=i["id"],
                    tls_id=i["tls_id"],
                    stop_line_m=float(i["stop_line_m"]),
                    vert_min=int(i.get("vert_min", 10)),
                    vert_max=int(i.get("vert_max", 60)),
                    jaune=int(i.get("jaune", 3)),
                    tout_rouge=int(i.get("tout_rouge", 2)),
                    approches=tuple(
                        ApproachConfig(id=a["id"], edge_id=a["edge_id"])
                        for a in i.get("approches", [])
                    ),
                    exit_edges=tuple(i.get("exit_edges", [])),
                    fixed_plan=tuple(
                        FixedPlanStep(phase_index=int(p["phase_index"]), duration_s=int(p["duration_s"]))
                        for p in i.get("fixed_plan", [])
                    ),
                )
                for i in raw["intersections"]
            ),
            key=lambda inter: inter.id,
        )
    )
    zone = raw.get("zone", {})
    return ScenarioConfig(
        id=raw["id"],
        nom=raw["nom"],
        reseau=raw["reseau"],
        niveau_demande=raw["niveau_demande"],
        duree_simulee=int(raw["duree_simulee"]),
        seed_default=int(raw.get("seed_default", 42)),
        net_file=_resolve_path(scenario_dir, raw["net_file"]),
        route_file=_resolve_path(scenario_dir, raw["route_file"]),
        boulevard_nom=raw["boulevard"]["nom"],
        troncons=troncons,
        zone_amont_m=float(zone.get("amont_m", 200.0)),
        zone_aval_m=float(zone.get("aval_m", 500.0)),
        intersections=intersections,
    )


def list_scenarios(scenarios_dir: Path | str | None = None) -> list[dict]:
    """Return metadata for all available scenario descriptors sorted by id."""
    base_dir = Path(scenarios_dir) if scenarios_dir else SCENARIOS_DIR
    if not base_dir.exists():
        return []
    scenarios = []
    for path in sorted(base_dir.glob("*.json")):
        cfg = load_scenario(path.stem, scenarios_dir=base_dir)
        scenarios.append({
            "id": cfg.id,
            "nom": cfg.nom,
            "reseau": cfg.reseau,
            "niveau_demande": cfg.niveau_demande,
            "duree_simulee": cfg.duree_simulee,
            "seed_default": cfg.seed_default,
            "intersections": [i.id for i in cfg.intersections],
        })
    return scenarios


def _utm_to_latlon(x: float, y: float, net_offset: tuple[float, float], zone: int) -> tuple[float, float]:
    """Convert SUMO planar coordinates (UTM WGS84) to (lat, lon) in degrees."""
    easting = x - net_offset[0]
    northing = y - net_offset[1]
    a = 6378137.0
    f = 1.0 / 298.257223563
    e2 = 2.0 * f - f * f
    ep2 = e2 / (1.0 - e2)
    k0 = 0.9996
    lon0 = math.radians((zone - 1) * 6 - 180 + 3)

    m = northing / k0
    mu = m / (a * (1.0 - e2 / 4.0 - 3.0 * e2 * e2 / 64.0 - 5.0 * (e2 ** 3) / 256.0))
    e1 = (1.0 - math.sqrt(1.0 - e2)) / (1.0 + math.sqrt(1.0 - e2))
    phi1 = (
        mu
        + (3.0 * e1 / 2.0 - 27.0 * (e1 ** 3) / 32.0) * math.sin(2.0 * mu)
        + (21.0 * (e1 ** 2) / 16.0 - 55.0 * (e1 ** 4) / 32.0) * math.sin(4.0 * mu)
        + (151.0 * (e1 ** 3) / 96.0) * math.sin(6.0 * mu)
    )
    sin_p = math.sin(phi1)
    cos_p = math.cos(phi1)
    tan_p = math.tan(phi1)
    n1 = a / math.sqrt(1.0 - e2 * sin_p * sin_p)
    t1 = tan_p * tan_p
    c1 = ep2 * cos_p * cos_p
    r1 = a * (1.0 - e2) / ((1.0 - e2 * sin_p * sin_p) ** 1.5)
    d = (easting - 500000.0) / (n1 * k0)

    lat = phi1 - (n1 * tan_p / r1) * (
        (d ** 2) / 2.0
        - (5.0 + 3.0 * t1 + 10.0 * c1 - 4.0 * c1 * c1 - 9.0 * ep2) * (d ** 4) / 24.0
    )
    lon = lon0 + (
        d
        - (1.0 + 2.0 * t1 + c1) * (d ** 3) / 6.0
        + (5.0 - 2.0 * c1 + 28.0 * t1 - 3.0 * c1 * c1 + 8.0 * ep2 + 24.0 * t1 * t1) * (d ** 5) / 120.0
    ) / cos_p
    return round(math.degrees(lat), 6), round(math.degrees(lon), 6)


def _parse_shape(shape_str: str, net_offset: tuple[float, float], zone: int) -> list[list[float]]:
    points = []
    for pair in shape_str.strip().split():
        xs, ys = pair.split(",")
        lat, lon = _utm_to_latlon(float(xs), float(ys), net_offset, zone)
        points.append([lat, lon])
    return points


def extract_network_topology(scenario: ScenarioConfig) -> dict:
    """Extract geo-referenced road polylines and intersections from the scenario's SUMO network."""
    root = ET.parse(scenario.net_file).getroot()
    loc = root.find("location")
    if loc is None:
        return {"scenario_id": scenario.id, "center": [33.596, -7.630], "edges": [], "intersections": []}

    off_parts = [float(v) for v in loc.attrib.get("netOffset", "0,0").split(",")]
    net_offset = (off_parts[0], off_parts[1])
    proj = loc.attrib.get("projParameter", "+zone=29")
    zone_match = re.search(r"\+zone=(\d+)", proj)
    zone = int(zone_match.group(1)) if zone_match else 29

    corridor_set = set(scenario.corridor_edges)
    edges = []
    edge_end_point: dict[str, list[float]] = {}
    all_lats: list[float] = []
    all_lons: list[float] = []

    for edge in root.findall("edge"):
        if edge.attrib.get("function"):
            continue
        edge_id = edge.attrib["id"]
        lane = edge.find("lane")
        if lane is None or "shape" not in lane.attrib:
            continue
        pts = _parse_shape(lane.attrib["shape"], net_offset, zone)
        if not pts:
            continue
        edges.append({"id": edge_id, "is_corridor": edge_id in corridor_set, "points": pts})
        edge_end_point[edge_id] = pts[-1]
        for lat, lon in pts:
            all_lats.append(lat)
            all_lons.append(lon)

    junction_coords: dict[str, tuple[float, float]] = {}
    for junction in root.findall("junction"):
        jid = junction.attrib.get("id")
        if jid and "x" in junction.attrib and "y" in junction.attrib:
            junction_coords[jid] = _utm_to_latlon(
                float(junction.attrib["x"]),
                float(junction.attrib["y"]),
                net_offset,
                zone,
            )

    intersections = []
    for inter in scenario.intersections:
        coord = junction_coords.get(inter.tls_id)
        approaches = [
            {
                "id": a.id,
                "edge_id": a.edge_id,
                "stop_point": edge_end_point.get(a.edge_id),
            }
            for a in inter.approches
        ]
        intersections.append({
            "id": inter.id,
            "tls_id": inter.tls_id,
            "lat": coord[0] if coord else (sum(all_lats) / len(all_lats) if all_lats else 33.596),
            "lon": coord[1] if coord else (sum(all_lons) / len(all_lons) if all_lons else -7.630),
            "approaches": approaches,
        })

    center = (
        [round(sum(all_lats) / len(all_lats), 6), round(sum(all_lons) / len(all_lons), 6)]
        if all_lats
        else [33.596, -7.630]
    )
    return {
        "scenario_id": scenario.id,
        "center": center,
        "edges": edges,
        "intersections": intersections,
    }
