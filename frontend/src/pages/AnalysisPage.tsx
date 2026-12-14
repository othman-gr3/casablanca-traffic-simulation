import { useEffect, useMemo, useState } from "react";
import {
  Alert,
  Card,
  CardContent,
  Chip,
  FormControl,
  Grid,
  InputLabel,
  MenuItem,
  Select,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableContainer,
  TableRow,
  Typography,
} from "@mui/material";
import { useParams } from "react-router-dom";
import Plot from "../Plot";
import PageHeading from "../components/PageHeading";
import HelpTip from "../components/HelpTip";
import TableHelpHeader from "../components/TableHelpHeader";
import {
  trafficApi,
  type SignalDecisionRecord,
  type SimulationRun,
  type VehicleDetailsResponse,
  type VehicleIndicatorRecord,
  type VehicleObservationRecord,
} from "../api";
import { extractDownstreamProfiles, extractSpaceTimePoints, parseJsonSafe } from "../utils/trafficStats";
import { MODE_COLORS } from "../trafficTheme";

export default function AnalysisPage() {
  const { id } = useParams();
  const [runs, setRuns] = useState<SimulationRun[]>([]);
  const [selectedRunId, setSelectedRunId] = useState<number | "">(id ? Number(id) : "");
  const [runInfo, setRunInfo] = useState<SimulationRun | null>(null);

  const [vehicles, setVehicles] = useState<string[]>([]);
  const [selectedVehicle, setSelectedVehicle] = useState("");
  const [vehicleDetails, setVehicleDetails] = useState<VehicleDetailsResponse | null>(null);

  const [observations, setObservations] = useState<VehicleObservationRecord[]>([]);
  const [indicators, setIndicators] = useState<VehicleIndicatorRecord[]>([]);
  const [decisions, setDecisions] = useState<SignalDecisionRecord[]>([]);
  const [errorMsg, setErrorMsg] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let disposed = false;
    trafficApi.simulations(0, 50).then((res) => {
      if (disposed) return;
      setRuns(res.data.content);
      if (!id && res.data.content.length > 0 && selectedRunId === "") {
        setSelectedRunId(res.data.content[0].runId);
      }
    }).catch((err) => { if (!disposed) setErrorMsg(err instanceof Error ? err.message : "Impossible de charger l’historique."); });
    return () => { disposed = true; };
  }, [id]);

  useEffect(() => {
    if (id) setSelectedRunId(Number(id));
  }, [id]);

  useEffect(() => {
    if (selectedRunId === "") return;
    let disposed = false;
    setErrorMsg("");
    setLoading(true);
    Promise.all([
      trafficApi.simulation(selectedRunId),
      trafficApi.vehicles(selectedRunId),
      trafficApi.observations(selectedRunId),
      trafficApi.indicators(selectedRunId),
      trafficApi.decisions(selectedRunId),
    ]).then(([runRes, vehRes, obsRes, indRes, decRes]) => {
      if (disposed) return;
      setRunInfo(runRes.data);
      setVehicles(vehRes.data);
      setSelectedVehicle(vehRes.data[0] ?? "");
      setObservations(obsRes.data);
      setIndicators(indRes.data);
      setDecisions(decRes.data);
    }).catch((err) => {
      if (!disposed) setErrorMsg(err instanceof Error ? err.message : "Impossible de charger les données de cette simulation.");
    }).finally(() => {
      if (!disposed) setLoading(false);
    });
    return () => { disposed = true; };
  }, [selectedRunId]);

  useEffect(() => {
    if (selectedRunId === "" || !selectedVehicle) {
      setVehicleDetails(null);
      return;
    }
    let disposed = false;
    trafficApi.vehicleDetails(selectedRunId, selectedVehicle)
      .then((res) => { if (!disposed) setVehicleDetails(res.data); })
      .catch((err) => { if (!disposed) { setVehicleDetails(null); setErrorMsg(err instanceof Error ? err.message : "Impossible de charger les observations du véhicule."); } });
    return () => { disposed = true; };
  }, [selectedRunId, selectedVehicle]);

  const spaceTime = useMemo(() => extractSpaceTimePoints(observations), [observations]);
  const downstreamProfiles = useMemo(() => extractDownstreamProfiles(indicators), [indicators]);

  const vehPositionObs = (vehicleDetails?.observations ?? []).filter((o) => o.observationType === "position");
  const vehIndicatorPayload = parseJsonSafe<Record<string, unknown>>(vehicleDetails?.indicators?.[0]?.payload);

  return (
    <Stack spacing={3}>
      <PageHeading
        title="Analyse d’une simulation"
        description="Suivez un véhicule dans le temps et l’espace, puis reliez ses vitesses aux phases et aux attentes."
        help="Choisissez une exécution terminée dans l’historique. Les courbes utilisent le temps simulé, les distances en mètres et les vitesses en mètres par seconde."
      />
      <Card>
        <CardContent>
          <Stack direction={{ xs: "column", md: "row" }} spacing={2} alignItems={{ md: "center" }}>
            <FormControl size="small" sx={{ minWidth: 320 }}>
              <InputLabel>Simulation</InputLabel>
              <Select
                title="Choisissez une exécution pour consulter ses véhicules, indicateurs et phases"
                value={selectedRunId}
                label="Simulation"
                onChange={(e) => setSelectedRunId(Number(e.target.value))}
              >
                {runs.map((r) => (
                  <MenuItem key={r.runId} value={r.runId}>
                    #{r.runId} · {r.scenarioId ?? "Boulevard"} · {r.controller === "FIXED" ? "Feu fixe" : "Max-Pressure"} · graine {r.seed ?? "—"} ({r.state ?? r.status})
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
            {runInfo && (
              <Stack direction="row" spacing={1} flexWrap="wrap">
                <Chip label={`Mode : ${runInfo.controller === "FIXED" ? "Feu fixe" : "Max-Pressure"}`} size="small" variant="outlined" title="La règle de régulation utilisée pour cette simulation" sx={{ color: MODE_COLORS[runInfo.controller], borderColor: MODE_COLORS[runInfo.controller] }} />
                <Chip label={`État : ${runInfo.state ?? runInfo.status}`} size="small" color={runInfo.state === "TERMINEE" || runInfo.state === "EN_COURS" ? "success" : runInfo.state === "EN_PREPARATION" ? "warning" : runInfo.state === "EN_ERREUR" ? "error" : "default"} title="TERMINEE : fin normale · ARRETEE : arrêt manuel · EN_ERREUR : échec" />
                <Chip
                  label={runInfo.complete ? "Complète" : "Incomplète"}
                  color={runInfo.complete ? "success" : "warning"}
                  size="small"
                />
              </Stack>
            )}
          </Stack>
          {errorMsg && <Alert severity="error" sx={{ mt: 2 }}>{errorMsg}</Alert>}
          {loading && <Typography sx={{ mt: 2 }} color="text.secondary">Chargement des données de simulation…</Typography>}
          {!loading && selectedRunId === "" && <Typography sx={{ mt: 2 }} color="text.secondary">Sélectionnez une simulation dans l’historique pour ouvrir son analyse.</Typography>}
        </CardContent>
      </Card>

      <Card>
        <CardContent>
          <Stack direction={{ xs: "column", md: "row" }} justifyContent="space-between" alignItems={{ md: "center" }} spacing={2} sx={{ mb: 2 }}>
            <Stack direction="row" spacing={0.75} alignItems="center">
              <Typography variant="h6">Vitesse et déplacement du véhicule</Typography>
              <HelpTip label="Aide sur les courbes véhicule" text="La première courbe relie la vitesse au temps simulé (s). La seconde relie la vitesse à la position sur le boulevard (m). Choisissez un véhicule pour afficher sa trajectoire." />
            </Stack>
            <FormControl size="small" sx={{ minWidth: 220 }}>
              <InputLabel>Véhicule</InputLabel>
              <Select title="Choisissez le véhicule dont vous voulez afficher la trajectoire" value={selectedVehicle} label="Véhicule" onChange={(e) => setSelectedVehicle(e.target.value)}>
                {vehicles.map((v) => (
                  <MenuItem key={v} value={v}>{v}</MenuItem>
                ))}
              </Select>
            </FormControl>
          </Stack>

          {vehIndicatorPayload && (
            <Stack direction="row" spacing={1} flexWrap="wrap" sx={{ mb: 2 }}>
              <Chip label={`Temps de parcours : ${String(vehIndicatorPayload.travel_time ?? "—")} s`} size="small" />
              <Chip label={`Arrêts : ${String(vehIndicatorPayload.stops ?? "—")}`} size="small" />
              <Chip label={`Attente cumulée à l’intersection : ${String(vehIndicatorPayload.approach_wait ?? "—")} s`} size="small" />
              <Chip label={`Vitesse moyenne : ${Number(vehIndicatorPayload.mean_speed ?? 0).toFixed(2)} m/s`} size="small" />
            </Stack>
          )}

          <Grid container spacing={2}>
            <Grid size={{ xs: 12, lg: 6 }}>
              <Plot
                data={[{
                  x: vehPositionObs.map((o) => o.simTime),
                  y: vehPositionObs.map((o) => o.speedMs ?? 0),
                  type: "scatter",
                  mode: "lines+markers",
                  name: "Vitesse en fonction du temps",
                  line: { color: "#1976d2" },
                  hovertemplate: "Temps simulé : %{x:.0f} s<br>Vitesse : %{y:.2f} m/s<extra></extra>",
                }]}
                layout={{
                  title: "Vitesse du véhicule en fonction du temps",
                  xaxis: { title: "Temps simulé (s)" },
                  yaxis: { title: "Vitesse (m/s)" },
                  autosize: true,
                  margin: { l: 55, r: 20, t: 45, b: 45 },
                }}
                style={{ width: "100%", height: "320px" }}
                useResizeHandler
              />
            </Grid>
            <Grid size={{ xs: 12, lg: 6 }}>
              <Plot
                data={[{
                  x: vehPositionObs.map((o) => o.positionM ?? 0),
                  y: vehPositionObs.map((o) => o.speedMs ?? 0),
                  type: "scatter",
                  mode: "lines+markers",
                  name: "Vitesse en fonction de la distance",
                  line: { color: "#176b82" },
                  hovertemplate: "Distance : %{x:.1f} m<br>Vitesse : %{y:.2f} m/s<extra></extra>",
                }]}
                layout={{
                  title: "Vitesse du véhicule en fonction de la distance",
                  xaxis: { title: "Position sur le boulevard (m)" },
                  yaxis: { title: "Vitesse (m/s)" },
                  autosize: true,
                  margin: { l: 55, r: 20, t: 45, b: 45 },
                }}
                style={{ width: "100%", height: "320px" }}
                useResizeHandler
              />
            </Grid>
          </Grid>
        </CardContent>
      </Card>

      <Grid container spacing={2}>
        <Grid size={{ xs: 12, lg: 7 }}>
          <Card>
            <CardContent>
              <Stack direction="row" spacing={0.75} alignItems="center" sx={{ mb: 1 }}>
                <Typography variant="h6">Diagramme espace-temps coloré par vitesse</Typography>
                <HelpTip label="Aide au diagramme espace-temps" text="Chaque point représente une observation : le temps simulé est sur l’axe horizontal, la position en mètres sur l’axe vertical. La couleur indique la vitesse en m/s." />
              </Stack>
              <Plot
                data={[{
                  x: spaceTime.times,
                  y: spaceTime.positions,
                  text: spaceTime.vehicleIds,
                  customdata: spaceTime.speeds,
                  type: "scatter",
                  mode: "markers",
                  marker: {
                    color: spaceTime.speeds,
                    colorscale: "RdYlGn",
                    cmin: 0,
                    cmax: 14,
                    size: 5,
                    showscale: true,
                    colorbar: { title: "m/s" },
                  },
                  hovertemplate: "Véhicule : %{text}<br>Temps simulé : %{x:.0f} s<br>Position : %{y:.1f} m<br>Vitesse : %{customdata:.2f} m/s<extra></extra>",
                }]}
                layout={{
                  title: "Trajectoires sur le boulevard selon le temps et la distance",
                  xaxis: { title: "Temps simulé (s)" },
                  yaxis: { title: "Position sur le boulevard (m)" },
                  autosize: true,
                  margin: { l: 60, r: 20, t: 45, b: 45 },
                }}
                style={{ width: "100%", height: "380px" }}
                useResizeHandler
              />
            </CardContent>
          </Card>
        </Grid>

        <Grid size={{ xs: 12, lg: 5 }}>
          <Card>
            <CardContent>
              <Stack direction="row" spacing={0.75} alignItems="center" sx={{ mb: 1 }}>
                <Typography variant="h6">Profil de vitesse en aval</Typography>
                <HelpTip label="Aide au profil en aval" text="Compare la vitesse moyenne après le feu pour les véhicules qui ont attendu et ceux qui n’ont pas attendu. L’écart en aval aide à voir l’effet du passage au carrefour." />
              </Stack>
              <Plot
                data={[
                  {
                    x: downstreamProfiles.waited.map((b) => b.dx_m),
                    y: downstreamProfiles.waited.map((b) => b.mean_speed),
                    customdata: downstreamProfiles.waited.map((b) => b.samples),
                    type: "scatter",
                    mode: "lines+markers",
                    name: "Véhicules ayant attendu",
                    line: { color: "#d32f2f" },
                    hovertemplate: "Véhicules ayant attendu<br>Distance après le feu : %{x:.0f} m<br>Vitesse moyenne : %{y:.2f} m/s<br>Observations : %{customdata}<extra></extra>",
                  },
                  {
                    x: downstreamProfiles.notWaited.map((b) => b.dx_m),
                    y: downstreamProfiles.notWaited.map((b) => b.mean_speed),
                    customdata: downstreamProfiles.notWaited.map((b) => b.samples),
                    type: "scatter",
                    mode: "lines+markers",
                    name: "Véhicules sans attente",
                    line: { color: "#2e7d32" },
                    hovertemplate: "Véhicules sans attente<br>Distance après le feu : %{x:.0f} m<br>Vitesse moyenne : %{y:.2f} m/s<br>Observations : %{customdata}<extra></extra>",
                  },
                ]}
                layout={{
                  title: "Vitesse en aval selon l’attente au carrefour",
                  xaxis: { title: "Distance en aval de la ligne d’arrêt (m)" },
                  yaxis: { title: "Vitesse moyenne (m/s)" },
                  autosize: true,
                  legend: { orientation: "h", x: 0, y: -0.24, xanchor: "left", yanchor: "top" },
                  margin: { l: 55, r: 20, t: 45, b: 85 },
                }}
                style={{ width: "100%", height: "380px" }}
                useResizeHandler
              />
            </CardContent>
          </Card>
        </Grid>
      </Grid>

      <Card>
        <CardContent>
          <Stack direction="row" spacing={0.75} alignItems="center" sx={{ mb: 1 }}>
            <Typography variant="h6">Historique des changements de phase</Typography>
            <HelpTip label="Aide sur les phases" text="Chaque ligne indique à quel temps simulé le contrôleur a choisi une nouvelle phase, avec la durée de vert et les pressions estimées." />
          </Stack>
          <TableContainer sx={{ overflowX: "auto" }}><Table size="small" sx={{ minWidth: 560 }}>
            <TableHead>
              <TableRow>
                <TableCell><TableHelpHeader label="Temps simulé (s)" explanation="Instant de la simulation auquel la décision a été prise, en secondes simulées." /></TableCell>
                <TableCell><TableHelpHeader label="Intersection" explanation="Carrefour auquel cette décision de commande s’applique." /></TableCell>
                <TableCell><TableHelpHeader label="Phase précédente → phase choisie" explanation="Mouvement de trafic servi avant la décision, puis mouvement sélectionné par le contrôleur." /></TableCell>
                <TableCell><TableHelpHeader label="Durée du vert (s)" explanation="Durée prévue de la phase verte, en secondes simulées." /></TableCell>
                <TableCell><TableHelpHeader label="Pressions" explanation="Valeurs de pression estimées pour les mouvements du carrefour ; elles aident Max-Pressure à choisir la phase." /></TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {decisions.map((d) => (
                <TableRow key={d.id}>
                  <TableCell>{d.simulationTime}</TableCell>
                  <TableCell>{d.intersectionId}</TableCell>
                  <TableCell>{d.fromPhase} → {d.toPhase}</TableCell>
                  <TableCell>{d.greenDuration ?? "—"}</TableCell>
                  <TableCell>{d.pressuresJson ?? "—"}</TableCell>
                </TableRow>
              ))}
              {decisions.length === 0 && (
                <TableRow><TableCell colSpan={5}>Aucun changement de phase enregistré.</TableCell></TableRow>
              )}
            </TableBody>
          </Table></TableContainer>
        </CardContent>
      </Card>
    </Stack>
  );
}
