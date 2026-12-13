import { useEffect, useRef, useState } from "react";
import type * as Leaflet from "leaflet";
import { Box, Chip, Stack, Typography } from "@mui/material";
import type { MapVehicle, NetworkTopology } from "../api";
import HelpTip from "./HelpTip";

interface Props {
  topology: NetworkTopology | null;
  vehicles: MapVehicle[];
  approachSignals: Record<string, string>;
  simTime: number | null;
}

function vehicleColor(speed: number): string {
  if (speed < 0.1) return "#d32f2f";
  if (speed < 8.0) return "#ed6c02";
  return "#2e7d32";
}

function lightColor(signal: string | undefined): string {
  if (signal === "VERT") return "#00c853";
  if (signal === "JAUNE") return "#ffd600";
  return "#d50000";
}

function textTooltip(text: string): HTMLElement {
  const element = document.createElement("span");
  element.textContent = text;
  return element;
}

export default function LiveMap({ topology, vehicles, approachSignals, simTime }: Props) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const leafletRef = useRef<typeof Leaflet | null>(null);
  const mapRef = useRef<Leaflet.Map | null>(null);
  const roadLayerRef = useRef<Leaflet.LayerGroup | null>(null);
  const signalMarkersRef = useRef<Map<string, Leaflet.CircleMarker>>(new Map());
  const vehicleMarkersRef = useRef<Map<string, Leaflet.CircleMarker>>(new Map());
  const vehicleLayerRef = useRef<Leaflet.LayerGroup | null>(null);
  const [mapReady, setMapReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    if (!containerRef.current || mapRef.current) return undefined;

    (async () => {
      const [LModule] = await Promise.all([
        import("leaflet"),
        import("leaflet/dist/leaflet.css"),
      ]);
      if (cancelled || !containerRef.current) return;
      const L = LModule.default;
      leafletRef.current = L;

      const center: [number, number] = topology?.center ?? [33.5964, -7.6305];
      const map = L.map(containerRef.current, { center, zoom: 17 });
      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution: "&copy; OpenStreetMap contributors",
        maxZoom: 19,
      }).addTo(map);

      roadLayerRef.current = L.layerGroup().addTo(map);
      vehicleLayerRef.current = L.layerGroup().addTo(map);
      mapRef.current = map;
      setMapReady(true);
    })();

    return () => {
      cancelled = true;
      mapRef.current?.remove();
      mapRef.current = null;
      roadLayerRef.current = null;
      vehicleLayerRef.current = null;
      signalMarkersRef.current.clear();
      vehicleMarkersRef.current.clear();
    };
  }, []);

  useEffect(() => {
    const L = leafletRef.current;
    const map = mapRef.current;
    const roadLayer = roadLayerRef.current;
    if (!L || !map || !roadLayer || !topology) return;

    roadLayer.clearLayers();
    signalMarkersRef.current.clear();

    for (const edge of topology.edges) {
      L.polyline(edge.points, {
        color: edge.is_corridor ? "#1565c0" : "#607d8b",
        weight: edge.is_corridor ? 5 : 3,
        opacity: 0.75,
      }).addTo(roadLayer);
    }

    for (const inter of topology.intersections) {
      for (const app of inter.approaches) {
        if (!app.stop_point) continue;
        const marker = L.circleMarker(app.stop_point, {
          radius: 8,
          color: "#111",
          weight: 2,
          fillColor: lightColor(approachSignals[app.edge_id]),
          fillOpacity: 0.95,
        })
          .bindTooltip(textTooltip(`${inter.id} — ${app.id}`))
          .addTo(roadLayer);
        signalMarkersRef.current.set(app.edge_id, marker);
      }
    }

    if (topology.center) {
      map.setView(topology.center, 17);
    }
  }, [topology, mapReady]);

  useEffect(() => {
    for (const [edgeId, marker] of signalMarkersRef.current.entries()) {
      marker.setStyle({ fillColor: lightColor(approachSignals[edgeId]) });
    }
  }, [approachSignals]);

  useEffect(() => {
    const L = leafletRef.current;
    const layer = vehicleLayerRef.current;
    if (!L || !layer) return;
    const markers = vehicleMarkersRef.current;
    const seen = new Set<string>();

    for (const v of vehicles) {
      seen.add(v.id);
      const color = vehicleColor(v.speed);
      const existing = markers.get(v.id);
      if (existing) {
        existing.setLatLng([v.lat, v.lon]);
        existing.setStyle({ fillColor: color, color: "#ffffff" });
        existing.setTooltipContent(textTooltip(`${v.id} — vitesse ${v.speed.toFixed(1)} m/s — attente ${v.wait.toFixed(0)} s`));
      } else {
        const marker = L.circleMarker([v.lat, v.lon], {
          radius: 6,
          color: "#ffffff",
          weight: 1.5,
          fillColor: color,
          fillOpacity: 0.95,
        })
          .bindTooltip(textTooltip(`${v.id} — vitesse ${v.speed.toFixed(1)} m/s — attente ${v.wait.toFixed(0)} s`))
          .addTo(layer);
        markers.set(v.id, marker);
      }
    }

    for (const [vehId, marker] of markers.entries()) {
      if (!seen.has(vehId)) {
        layer.removeLayer(marker);
        markers.delete(vehId);
      }
    }
  }, [vehicles]);

  return (
    <Box>
      <Stack direction="row" justifyContent="space-between" alignItems="center" flexWrap="wrap" spacing={1} sx={{ mb: 1.5 }}>
        <Stack direction="row" spacing={0.75} alignItems="center">
          <Typography variant="h6">Carte de la simulation</Typography>
          <HelpTip label="Aide sur la carte" text="Les traits montrent les tronçons du réseau. Les feux et véhicules se mettent à jour pendant la simulation. La couleur des véhicules correspond à leur vitesse : vert fluide, ambre ralenti, rouge à l’arrêt." />
        </Stack>
        <Stack direction="row" spacing={1} flexWrap="wrap">
          <Chip label={`t = ${simTime ?? 0} s`} size="small" variant="outlined" />
          <Chip label={`Véhicules actifs : ${vehicles.length}`} size="small" color="primary" variant="outlined" />
          <Chip label="En mouvement ≥ 8 m/s" size="small" sx={{ bgcolor: "#e8f5e9", color: "#2e7d32" }} />
          <Chip label="Ralentis" size="small" sx={{ bgcolor: "#fff3e0", color: "#e65100" }} />
          <Chip label="À l’arrêt" size="small" sx={{ bgcolor: "#ffebee", color: "#c62828" }} />
        </Stack>
      </Stack>
      <Box
        ref={containerRef}
        aria-label="Carte interactive du réseau routier simulé, des feux et des véhicules"
        sx={{
          width: "100%",
          height: 440,
          borderRadius: 1,
          overflow: "hidden",
          border: "1px solid #e0e0e0",
        }}
      />
    </Box>
  );
}
