import { useEffect, useMemo, useRef, useState } from "react";
import {
  Alert,
  Box,
  Button,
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
  TableRow,
  TextField,
  Typography,
} from "@mui/material";
import { Link as RouterLink } from "react-router-dom";
import Plot from "../Plot";
import LiveMap from "../components/LiveMap";
import PageHeading from "../components/PageHeading";
import HelpTip from "../components/HelpTip";
import TableHelpHeader from "../components/TableHelpHeader";
import {
  frenchApiError,
  trafficApi,
  type MapVehicle,
  type NetworkTopology,
  type Scenario,
  type SimulationMode,
  type SimulationRun,
} from "../api";
import { extractQueueSeries } from "../utils/trafficStats";
import { createTrafficConnection } from "../websocket";
import { MODE_COLORS } from "../trafficTheme";

type LiveEvent = Record<string, unknown>;

function stateColor(state: string | null | undefined): "default" | "info" | "success" | "warning" | "error" {
  switch (state) {
    case "EN_PREPARATION":
      return "warning";
    case "EN_COURS":
      return "success";
    case "TERMINEE":
      return "success";
    case "ARRETEE":
      return "default";
    case "EN_ERREUR":
      return "error";
    default:
      return "default";
  }
}

function signalColor(signal: string | null | undefined): "success" | "warning" | "error" | "default" {
  if (signal === "VERT") return "success";
  if (signal === "JAUNE") return "warning";
  if (signal === "TOUT_ROUGE") return "error";
  return "default";
}

export default function LiveDashboardPage() {
  const [scenarios, setScenarios] = useState<Scenario[]>([]);
  const [topology, setTopology] = useState<NetworkTopology | null>(null);
  const [topologyLoading, setTopologyLoading] = useState(true);
  const [topologyError, setTopologyError] = useState("");
  const [scenarioId, setScenarioId] = useState("casablanca_medium");
  const [mode, setMode] = useState<SimulationMode>("MAXPRESSURE");
  const [seed, setSeed] = useState(77);
  const [steps, setSteps] = useState(3600);

  const [activeRun, setActiveRun] = useState<SimulationRun | null>(null);
  const [message, setMessage] = useState("");
  const [errorMsg, setErrorMsg] = useState("");
  const [wsConnected, setWsConnected] = useState(false);
  const pendingEvents = useRef<{ observations: LiveEvent[]; intersections: LiveEvent[]; indicators: LiveEvent[]; decisions: LiveEvent[]; alerts: LiveEvent[] }>({ observations: [], intersections: [], indicators: [], decisions: [], alerts: [] });

  const [intersectionEvents, setIntersectionEvents] = useState<LiveEvent[]>([]);
  const [observationEvents, setObservationEvents] = useState<LiveEvent[]>([]);
  const [decisionEvents, setDecisionEvents] = useState<LiveEvent[]>([]);
  const [alertEvents, setAlertEvents] = useState<LiveEvent[]>([]);
  const [decisionLoadError, setDecisionLoadError] = useState("");
  const [alertLoadError, setAlertLoadError] = useState("");
  const [indicatorEvents, setIndicatorEvents] = useState<LiveEvent[]>([]);

  useEffect(() => {
    trafficApi.scenarios().then((res) => {
      setScenarios(res.data);
      const selected = res.data.find((s) => s.id === scenarioId) ?? res.data[0];
      if (selected) {
        setScenarioId(selected.id);
        setSeed(selected.seedDefault);
        setSteps(selected.dureeSimulee);
      }
    }).catch((err) => {
      setErrorMsg(err instanceof Error ? `Impossible de charger les scénarios : ${err.message}` : "Impossible de charger les scénarios.");
    });

    trafficApi.simulations(0, 5).then((res) => {
      const running = res.data.content.find((s) => s.state === "EN_COURS" || s.state === "EN_PREPARATION");
      if (running) setActiveRun(running);
    }).catch(() => {});
  }, []);

  useEffect(() => {
    let disposed = false;
    setTopologyLoading(true);
    setTopologyError("");
    trafficApi.topology(scenarioId).then((res) => { if (!disposed) setTopology(res.data); })
      .catch((err) => { if (!disposed) setTopologyError(frenchApiError(err, "Impossible de charger le réseau du scénario.")); })
      .finally(() => { if (!disposed) setTopologyLoading(false); });
    return () => { disposed = true; };
  }, [scenarioId]);

  const currentRunId = activeRun?.runId ?? null;

  useEffect(() => {
    if (currentRunId === null) return undefined;
    let disposed = false;
    setDecisionLoadError("");
    setAlertLoadError("");
    void trafficApi.decisions(currentRunId).then(({ data }) => {
      if (disposed) return;
      const past = data.map((row) => {
        try { return JSON.parse(row.payload) as LiveEvent; }
        catch { return { intersection_id: row.intersectionId, t: row.simulationTime, previous_phase: row.fromPhase, chosen_phase: row.toPhase, green_duration: row.greenDuration }; }
      });
      setDecisionEvents((current) => [...current, ...past].filter((event, index, all) => all.findIndex(other =>
        String(other.intersection_id) === String(event.intersection_id) && Number(other.t ?? other.sim_time) === Number(event.t ?? event.sim_time)) === index)
        .sort((a, b) => Number(b.t ?? b.sim_time ?? 0) - Number(a.t ?? a.sim_time ?? 0)).slice(0, 100));
    }).catch(() => { if (!disposed) setDecisionLoadError("Impossible de récupérer les décisions enregistrées."); });
    void trafficApi.alerts(currentRunId).then(({ data }) => {
      if (disposed) return;
      const past = data.map((row) => ({ idempotency_key: row.idempotencyKey, t: row.simulationTime,
        intersection_id: row.intersectionId, alert_type: row.alertType, severity: row.severity }));
      setAlertEvents((current) => [...current, ...past].filter((event, index, all) => all.findIndex(other =>
        String(other.idempotency_key) === String(event.idempotency_key)) === index)
        .sort((a, b) => Number(b.t ?? 0) - Number(a.t ?? 0)).slice(0, 100));
    }).catch(() => { if (!disposed) setAlertLoadError("Impossible de récupérer les alertes enregistrées."); });
    return () => { disposed = true; };
  }, [currentRunId]);

  useEffect(() => {
    if (currentRunId === null || !["EN_COURS", "EN_PREPARATION"].includes(activeRun?.state ?? "")) {
      setWsConnected(false);
      return undefined;
    }
    const client = createTrafficConnection(currentRunId, (channel, ev) => {
      const key = channel;
      pendingEvents.current[key].push(ev);
      const cap = key === "indicators" ? 200 : 300;
      if (pendingEvents.current[key].length > cap) pendingEvents.current[key].splice(0, pendingEvents.current[key].length - cap);
    }, setWsConnected);
    const flush = window.setInterval(() => {
      const batch = pendingEvents.current;
      if (batch.intersections.length) {
        const events = batch.intersections.splice(0);
        setIntersectionEvents((current) => [...current, ...events]
          .sort((a, b) => Number(a.sim_time ?? a.t ?? 0) - Number(b.sim_time ?? b.t ?? 0))
          .slice(-300));
      }
      if (batch.observations.length) {
        const events = batch.observations.splice(0);
        setObservationEvents((current) => [...events, ...current].slice(0, 300));
      }
      if (batch.indicators.length) {
        const events = batch.indicators.splice(0);
        setIndicatorEvents((current) => [...current, ...events].slice(-200));
      }
      if (batch.decisions.length) {
        const events = batch.decisions.splice(0);
        setDecisionEvents((current) => [...events, ...current].filter((event, index, all) => all.findIndex(other =>
          String(other.intersection_id) === String(event.intersection_id) && Number(other.t ?? other.sim_time) === Number(event.t ?? event.sim_time)) === index)
          .sort((a, b) => Number(b.t ?? b.sim_time ?? 0) - Number(a.t ?? a.sim_time ?? 0)).slice(0, 100));
      }
      if (batch.alerts.length) {
        const events = batch.alerts.splice(0);
        setAlertEvents((current) => [...events, ...current].filter((event, index, all) => all.findIndex(other =>
          String(other.idempotency_key) === String(event.idempotency_key)) === index)
          .sort((a, b) => Number(b.t ?? b.sim_time ?? 0) - Number(a.t ?? a.sim_time ?? 0)).slice(0, 100));
      }
    }, 1000);
    return () => {
      setWsConnected(false);
      window.clearInterval(flush);
      pendingEvents.current = { observations: [], intersections: [], indicators: [], decisions: [], alerts: [] };
      void client.deactivate();
    };
  }, [currentRunId, activeRun?.state]);

  useEffect(() => {
    if (currentRunId === null || !["EN_COURS", "EN_PREPARATION"].includes(activeRun?.state ?? "")) return undefined;
    let disposed = false;
    const refresh = () => trafficApi.simulation(currentRunId).then(({ data }) => {
      if (!disposed) setActiveRun(data);
    }).catch(() => undefined);
    void refresh();
    const timer = window.setInterval(() => void refresh(), 2000);
    return () => {
      disposed = true;
      window.clearInterval(timer);
    };
  }, [currentRunId, activeRun?.state]);

  const launch = async () => {
    setErrorMsg("");
    setMessage("");
    if (!scenarios.some((scenario) => scenario.id === scenarioId)
      || !["FIXED", "MAXPRESSURE"].includes(mode)
      || !Number.isInteger(seed) || seed < 0
      || !Number.isInteger(steps) || steps < 1 || steps > 2_147_483_647) {
      setErrorMsg("Vérifiez le scénario, le mode, la graine et la durée simulée (entiers positifs, graine éventuellement nulle).");
      return;
    }
    if (activeRun && ["EN_PREPARATION", "EN_COURS"].includes(activeRun.state ?? "")) {
      setErrorMsg("Une simulation est déjà active. Arrêtez-la ou attendez sa fin avant d’en démarrer une autre.");
      return;
    }
    try {
      const response = await trafficApi.launch({
        scenarioId,
        seed,
        mode,
        steps,
      });
      setActiveRun(response.data);
      setIntersectionEvents([]);
      setObservationEvents([]);
      setDecisionEvents([]);
      setAlertEvents([]);
      setIndicatorEvents([]);
      setMessage(`Simulation n° ${response.data.runId} démarrée en mode ${response.data.controller === "FIXED" ? "Feu fixe" : "Max-Pressure"}, graine ${response.data.seed}, durée ${response.data.stepsRequested ?? steps} s simulées.`);
    } catch (err) {
      const detail = (err as { response?: { data?: { error?: string } } }).response?.data?.error;
      setErrorMsg(detail ?? frenchApiError(err, "Impossible de démarrer la simulation."));
    }
  };

  const stop = async () => {
    if (!activeRun) return;
    setErrorMsg("");
    try {
      const response = await trafficApi.stop(activeRun.runId);
      setActiveRun(response.data);
      setMessage(`Simulation n° ${response.data.runId} arrêtée.`);
    } catch (err) {
      const detail = (err as { response?: { data?: { error?: string } } }).response?.data?.error;
      setErrorMsg(detail ?? frenchApiError(err, "Impossible d’arrêter la simulation."));
    }
  };

  const latestIntersection = intersectionEvents[intersectionEvents.length - 1];
  const mapVehicles = Array.isArray(latestIntersection?.map_vehicles)
    ? (latestIntersection.map_vehicles as MapVehicle[])
    : [];
  const approachSignals =
    (latestIntersection?.approach_signals as Record<string, string> | undefined) ?? {};
  const latestSimTime = latestIntersection ? Number(latestIntersection.sim_time ?? latestIntersection.t) : null;
  const speedTimes = intersectionEvents.map((e) => Number(e.sim_time ?? e.t));
  const speeds = intersectionEvents.map((e) => Number(e.boulevard_avg_speed ?? 0));
  const queueSeries = useMemo(() => extractQueueSeries(intersectionEvents), [intersectionEvents]);

  const flowIndicators = indicatorEvents.filter((e) => e.nature === "throughput" || e.kind === "flow");
  const latestFlowMap = new Map<number, number>();
  for (const ind of flowIndicators) {
    latestFlowMap.set(Number(ind.window_start ?? ind.start ?? ind.t), Number(ind.completed_vehicles ?? ind.value ?? 0));
  }
  const flowTimes = Array.from(latestFlowMap.keys()).sort((a, b) => a - b);
  const flowValues = flowTimes.map((t) => {
    const entry = flowIndicators.find((item) => Number(item.window_start ?? item.start ?? item.t) === t);
    const windowSeconds = Number(entry?.window_seconds ?? 60);
    return (latestFlowMap.get(t) ?? 0) * 60 / windowSeconds;
  });
  const latestMeanWait = [...indicatorEvents].reverse().find((event) => event.nature === "mean_wait");
  const latestMaxWait = [...indicatorEvents].reverse().find((event) => event.nature === "max_wait");
  const latestQueueCount = Object.values((latestIntersection?.queues as Record<string, number>) ?? {}).reduce((sum, value) => sum + Number(value || 0), 0);
  const latestSpeed = Number(latestIntersection?.boulevard_avg_speed ?? 0);

  return (
    <Stack spacing={3}>
      <PageHeading
        title="Lancement et suivi en direct"
        description="Choisissez un scénario et une règle de feu, puis observez la circulation simulée évoluer."
        help="Choisissez le Scénario, le Mode, la Graine et la Durée simulée. Le bouton Démo rapide règle la durée à 300 secondes simulées. Le temps réel d’exécution dépend de la machine. Une seule simulation peut tourner à la fois."
      />
      <Card>
        <CardContent>
          <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 2 }}>
            <Stack direction="row" spacing={0.75} alignItems="center">
              <Typography variant="h6">Lancement de simulation</Typography>
              <HelpTip label="Aide au lancement" text="Le scénario définit le réseau et la demande. La graine permet de rejouer les mêmes conditions. La durée est en secondes simulées, pas en minutes réelles. Feu fixe applique un cycle défini ; Max-Pressure adapte les phases aux files. Démarrer lance la simulation, Arrêter l’interrompt." />
            </Stack>
            {activeRun && (
              <Stack direction="row" spacing={1} alignItems="center">
                <Chip label={`#${activeRun.runId}`} size="small" />
                <Chip
                  label={activeRun.controller === "FIXED" ? "Feu fixe" : "Max-Pressure"}
                  size="small"
                  variant="outlined"
                  sx={{ color: MODE_COLORS[activeRun.controller], borderColor: MODE_COLORS[activeRun.controller] }}
                />
                <Chip label={activeRun.state ?? activeRun.status} color={stateColor(activeRun.state)} size="small" title="EN_PREPARATION : démarrage · EN_COURS : calcul actif · TERMINEE : fin normale · ARRETEE : arrêt manuel · EN_ERREUR : échec" />
                {activeRun.state === "TERMINEE" && (
                  <Button component={RouterLink} to={`/analysis/${activeRun.runId}`} size="small" variant="outlined" title="Ouvrir les courbes et les détails de cette exécution">
                    Rouvrir l’analyse
                  </Button>
                )}
              </Stack>
            )}
          </Stack>
          <Stack direction={{ xs: "column", md: "row" }} spacing={2} flexWrap="wrap" alignItems={{ md: "center" }}>
            <FormControl size="small" sx={{ minWidth: 230 }}>
              <InputLabel>Scénario</InputLabel>
              <Select value={scenarioId} label="Scénario" onChange={(e) => {
                const nextId = e.target.value;
                setScenarioId(nextId);
                const selected = scenarios.find((item) => item.id === nextId);
                if (selected) { setSeed(selected.seedDefault); setSteps(selected.dureeSimulee); }
              }}>
                {scenarios.map((s) => (
                  <MenuItem key={s.id} value={s.id}>
                    {s.nom} ({s.niveauDemande})
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
            <FormControl size="small" sx={{ minWidth: 160 }}>
              <InputLabel>Mode</InputLabel>
              <Select value={mode} label="Mode" onChange={(e) => setMode(e.target.value as SimulationMode)}>
                <MenuItem value="FIXED">Feu fixe</MenuItem>
                <MenuItem value="MAXPRESSURE">Max-Pressure</MenuItem>
              </Select>
            </FormControl>
            <TextField label="Graine" type="number" size="small" title="Entier positif ou nul ; une même graine aide à reproduire les conditions" sx={{ width: 110 }} inputProps={{ min: 0, step: 1 }}
              value={seed} onChange={(e) => setSeed(Number(e.target.value))} />
            <TextField label="Durée simulée (s)" type="number" size="small" title="Durée de la simulation en secondes SUMO ; ce n’est pas le temps réel d’attente" sx={{ width: 170 }} inputProps={{ min: 1, step: 1 }}
              value={steps} onChange={(e) => setSteps(Number(e.target.value))} />
            <Button size="small" variant="outlined" title="Règle la durée à 300 secondes simulées pour une démonstration courte" onClick={() => setSteps(300)}>Démo rapide : 300 s</Button>
            <Stack direction="row" spacing={1} sx={{ ml: { md: "auto" } }}>
              <Button variant="contained" onClick={launch} title="Lance une simulation avec les paramètres choisis" disabled={!!activeRun && ["EN_PREPARATION", "EN_COURS"].includes(activeRun.state ?? "")}>Démarrer</Button>
              <Button
                variant="outlined"
                color="error"
                title="Arrête la simulation active et conserve les résultats déjà reçus"
                onClick={stop}
                disabled={!activeRun || (activeRun.state !== "EN_COURS" && activeRun.state !== "EN_PREPARATION")}
              >
                Arrêter
              </Button>
            </Stack>
          </Stack>
          {currentRunId !== null && <Alert sx={{ mt: 2 }} severity={wsConnected ? "success" : "warning"}>{wsConnected ? "Flux temps réel connecté." : "Reconnexion au flux temps réel…"}</Alert>}
          {message && <Alert sx={{ mt: 2 }} severity="info">{message}</Alert>}
          {errorMsg && <Alert sx={{ mt: 2 }} severity="error">{errorMsg}</Alert>}
        </CardContent>
      </Card>

      <Stack direction="row" spacing={0.75} alignItems="center" sx={{ mb: -2 }}>
        <Typography variant="h6">Repères en direct</Typography>
        <HelpTip label="Aide sur les indicateurs" text="La vitesse est en m/s, les files et véhicules sont des nombres de véhicules, l’attente est en secondes et le débit en véhicules par minute. Les données arrivent pendant le temps simulé." />
      </Stack>
      <Grid container spacing={2} aria-label="Indicateurs en direct">
        {[
          ["Vitesse moyenne", `${latestSpeed.toFixed(1)} m/s`],
          ["File cumulée", `${latestQueueCount.toFixed(0)} véhicules`],
          ["Attente moyenne", latestMeanWait ? `${Number(latestMeanWait.value ?? latestMeanWait.valeur ?? 0).toFixed(1)} s` : "En attente des indicateurs"],
          ["Attente maximale", latestMaxWait ? `${Number(latestMaxWait.value ?? latestMaxWait.valeur ?? 0).toFixed(1)} s` : "En attente des indicateurs"],
          ["Débit", flowValues.length ? `${flowValues.at(-1)?.toFixed(1)} véhicules/min` : "En attente des sorties"],
        ].map(([label, value]) => (
          <Grid key={label} size={{ xs: 12, sm: 6, lg: 2.4 }}>
            <Card><CardContent><Typography variant="body2" color="text.secondary">{label}</Typography><Typography variant="h6" sx={{ mt: 0.5 }}>{value}</Typography></CardContent></Card>
          </Grid>
        ))}
      </Grid>

      <Card>
        <CardContent>
          {topologyError ? <Alert severity="error">{topologyError}</Alert> : topologyLoading ? <Typography color="text.secondary">Chargement du réseau du scénario…</Typography> : <LiveMap
            topology={topology}
            vehicles={mapVehicles}
            approachSignals={approachSignals}
            simTime={latestSimTime}
          />}
        </CardContent>
      </Card>

      <Card>
        <CardContent>
          <Stack direction="row" spacing={0.75} alignItems="center" sx={{ mb: 1 }}>
            <Typography variant="h6">État des intersections et files</Typography>
            <HelpTip label="Aide sur les intersections" text="La phase et la couleur du feu sont celles du dernier message reçu. Les files indiquent le nombre de véhicules en attente par approche. Le temps simulé est l’horloge de SUMO, différente du temps réel passé devant l’écran." />
          </Stack>
          {!latestIntersection ? (
            <Typography color="text.secondary">En attente des premières données de simulation…</Typography>
          ) : (
            <Stack direction={{ xs: "column", md: "row" }} spacing={3} alignItems="center">
              <Stack direction="row" spacing={1} alignItems="center">
                <Typography>Intersection <strong>{String(latestIntersection.intersection_id ?? "—")}</strong></Typography>
                <Chip
                  label={`Signal ${String(latestIntersection.signal ?? "—")} · Phase ${String(latestIntersection.phase_active ?? "—")}`}
                  color={signalColor(String(latestIntersection.signal ?? ""))}
                />
                <Chip label={`Temps simulé : ${String(latestIntersection.sim_time ?? latestIntersection.t)} / ${activeRun?.stepsRequested ?? "—"} s`} variant="outlined" />
              </Stack>
              <Stack direction="row" spacing={1} flexWrap="wrap">
                {Object.entries((latestIntersection.queues as Record<string, number>) ?? {}).map(([road, q]) => (
                  <Chip key={road} label={`${road} : ${q} véhicules`} size="small" variant="outlined" />
                ))}
              </Stack>
            </Stack>
          )}
        </CardContent>
      </Card>

      <Grid container spacing={2}>
        <Grid size={{ xs: 12, lg: 6 }}>
          <Card>
            <CardContent>
              <Stack direction="row" spacing={0.75} alignItems="center" sx={{ mb: 0.5 }}>
                <Typography variant="h6">Vitesse moyenne du boulevard</Typography>
                <HelpTip label="Aide à la vitesse moyenne" text="La courbe montre la vitesse moyenne de la circulation à chaque instant simulé. Une baisse indique un trafic qui ralentit ; l’unité est le mètre par seconde (m/s)." />
              </Stack>
              <Typography variant="body2" color="text.secondary">Évolution de la vitesse pendant la simulation.</Typography>
              <Plot
                data={[{
                  x: speedTimes,
                  y: speeds,
                  type: "scatter",
                  mode: "lines",
                  name: "Vitesse moyenne du boulevard",
                  line: { color: "#1976d2" },
                  hovertemplate: "Temps simulé : %{x:.0f} s<br>Vitesse moyenne : %{y:.2f} m/s<extra></extra>",
                }]}
                layout={{
                  title: "Vitesse moyenne en direct",
                  xaxis: { title: "Temps simulé (s)" },
                  yaxis: { title: "Vitesse moyenne (m/s)" },
                  autosize: true,
                  margin: { l: 55, r: 20, t: 45, b: 45 },
                }}
                style={{ width: "100%", height: "340px" }}
                useResizeHandler
              />
            </CardContent>
          </Card>
        </Grid>

        <Grid size={{ xs: 12, lg: 6 }}>
          <Card>
            <CardContent>
              <Stack direction="row" spacing={0.75} alignItems="center" sx={{ mb: 0.5 }}>
                <Typography variant="h6">Files d’attente par approche</Typography>
                <HelpTip label="Aide aux files d’attente" text="Chaque ligne colorée représente une approche, c’est-à-dire une entrée du carrefour. Les nombres dans la légende sont les identifiants techniques de ces routes. Plus la courbe monte, plus de véhicules attendent au feu." />
              </Stack>
              <Typography variant="body2" color="text.secondary">Chaque couleur correspond à une entrée du carrefour ; l’axe vertical compte les véhicules en attente.</Typography>
              <Plot
                data={Object.entries(queueSeries.byApproach).map(([approach, values]) => ({
                  x: queueSeries.times,
                  y: values,
                  type: "scatter",
                  mode: "lines",
                  name: approach,
                  hovertemplate: "Approche : %{fullData.name}<br>Temps simulé : %{x:.0f} s<br>File : %{y:.0f} véhicules<extra></extra>",
                }))}
                layout={{
                  title: "Longueur des files par approche",
                  xaxis: { title: "Temps simulé (s)" },
                  yaxis: { title: "File (véhicules)" },
                  autosize: true,
                  margin: { l: 55, r: 20, t: 45, b: 45 },
                }}
                style={{ width: "100%", height: "340px" }}
                useResizeHandler
              />
            </CardContent>
          </Card>
        </Grid>
      </Grid>

      <Grid container spacing={2}>
        <Grid size={{ xs: 12, lg: 6 }}>
          <Card>
            <CardContent>
              <Stack direction="row" spacing={0.75} alignItems="center" sx={{ mb: 0.5 }}>
                <Typography variant="h6">Débit de véhicules</Typography>
                <HelpTip label="Aide au débit" text="Le débit compte les véhicules ayant quitté le réseau pendant chaque fenêtre de 60 secondes simulées. Il est exprimé en véhicules par minute." />
              </Stack>
              <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>Nombre de véhicules sortis du réseau, calculé sur des fenêtres de 60 secondes simulées.</Typography>
              {!flowValues.length ? (
                <Box sx={{ minHeight: 260, display: "grid", placeItems: "center", textAlign: "center", px: 2 }}>
                  <Typography color="text.secondary">Aucune donnée de débit reçue pour le moment. La courbe apparaîtra lorsque des véhicules auront quitté le réseau simulé.</Typography>
                </Box>
              ) : (
              <Plot
                data={[{
                  x: flowTimes,
                  y: flowValues,
                  type: "bar",
                  name: "Débit (véhicules/min)",
                  marker: { color: "#2e7d32" },
                  hovertemplate: "Début de fenêtre : %{x:.0f} s simulées<br>Débit : %{y:.2f} véhicules/min<extra></extra>",
                }]}
                layout={{
                  title: "Débit sur fenêtres de 60 secondes",
                  xaxis: { title: "Début de fenêtre, temps simulé (s)" },
                  yaxis: { title: "Débit (véhicules/min)" },
                  autosize: true,
                  margin: { l: 55, r: 20, t: 45, b: 45 },
                }}
                style={{ width: "100%", height: "300px" }}
                useResizeHandler
              />
              )}
            </CardContent>
          </Card>
        </Grid>

        <Grid size={{ xs: 12, lg: 6 }}>
          <Card sx={{ height: "100%" }}>
            <CardContent>
            <Stack direction="row" spacing={0.75} alignItems="center" sx={{ mb: 1 }}>
              <Typography variant="h6">Dernières observations de véhicules</Typography>
              <HelpTip label="Aide aux observations" text="Cette table liste les derniers véhicules observés. Les unités sont affichées dans les en-têtes : temps et attente en secondes, vitesse en m/s." />
            </Stack>
              <Box sx={{ maxHeight: 260, overflow: "auto" }}>
                <Table size="small">
                  <TableHead>
                    <TableRow>
                      <TableCell><TableHelpHeader label="Temps simulé (s)" explanation="Instant de l’observation depuis le début de la simulation, en secondes simulées et non en temps réel." /></TableCell>
                      <TableCell><TableHelpHeader label="Véhicule" explanation="Identifiant du véhicule observé dans le scénario." /></TableCell>
                      <TableCell><TableHelpHeader label="Vitesse (m/s)" explanation="Vitesse instantanée du véhicule en mètres par seconde." /></TableCell>
                      <TableCell><TableHelpHeader label="Attente (s)" explanation="Temps cumulé pendant lequel le véhicule a attendu, en secondes simulées." /></TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {observationEvents.map((d, idx) => (
                      <TableRow key={String(d.idempotency_key ?? d.id ?? `${d.vehicle_id}-${d.sim_time}-${idx}`)}>
                        <TableCell>{String(d.sim_time ?? d.t)}</TableCell>
                        <TableCell>{String(d.vehicle_id ?? "—")}</TableCell>
                        <TableCell>{String(d.speed_ms ?? "—")}</TableCell>
                        <TableCell>{String(d.waiting_s ?? "—")}</TableCell>
                      </TableRow>
                    ))}
                    {observationEvents.length === 0 && (
                      <TableRow><TableCell colSpan={4}>Aucune observation de véhicule reçue.</TableCell></TableRow>
                    )}
                  </TableBody>
                </Table>
              </Box>
            </CardContent>
          </Card>
        </Grid>
      </Grid>

      <Grid container spacing={2}>
        <Grid size={{ xs: 12, lg: 6 }}><Card><CardContent>
          <Stack direction="row" spacing={0.75} alignItems="center"><Typography variant="h6">Décisions des feux</Typography><HelpTip label="Aide aux décisions" text="Chaque ligne indique un changement de phase demandé par le mode choisi. La transition passe ensuite par jaune et tout rouge." /></Stack>
          {decisionLoadError && <Alert severity="warning">{decisionLoadError}</Alert>}
          <Box sx={{ maxHeight: 260, overflow: "auto" }}><Table size="small"><TableHead><TableRow>
            <TableCell><TableHelpHeader label="Temps simulé (s)" explanation="Instant de la décision depuis le début de la simulation." /></TableCell>
            <TableCell><TableHelpHeader label="Intersection" explanation="Intersection dont le feu change de phase." /></TableCell>
            <TableCell><TableHelpHeader label="Phase" explanation="Phase précédente puis phase choisie." /></TableCell>
            <TableCell><TableHelpHeader label="Vert précédent (s)" explanation="Durée simulée du feu vert avant cette décision." /></TableCell>
          </TableRow></TableHead><TableBody>{decisionEvents.map((d, idx) => <TableRow key={String(d.idempotency_key ?? `${d.intersection_id}-${d.t}-${idx}`)}>
            <TableCell>{String(d.t ?? d.sim_time ?? "—")}</TableCell><TableCell>{String(d.intersection_id ?? "—")}</TableCell>
            <TableCell>{String(d.previous_phase ?? d.from_phase ?? "—")} → {String(d.chosen_phase ?? d.to_phase ?? "—")}</TableCell><TableCell>{String(d.green_duration ?? "—")}</TableCell>
          </TableRow>)}{decisionEvents.length === 0 && <TableRow><TableCell colSpan={4}>Aucune décision reçue pour le moment.</TableCell></TableRow>}</TableBody></Table></Box>
        </CardContent></Card></Grid>
        <Grid size={{ xs: 12, lg: 6 }}><Card><CardContent>
          <Stack direction="row" spacing={0.75} alignItems="center"><Typography variant="h6">Alertes de supervision</Typography><HelpTip label="Aide aux alertes" text="La supervision signale une vitesse faible sur le boulevard ou des changements fréquents de phase. Les alertes sont enregistrées pour cette simulation." /></Stack>
          {alertLoadError && <Alert severity="warning">{alertLoadError}</Alert>}
          <Box sx={{ maxHeight: 260, overflow: "auto" }}><Table size="small"><TableHead><TableRow>
            <TableCell><TableHelpHeader label="Temps simulé (s)" explanation="Instant simulé où le seuil a été franchi." /></TableCell>
            <TableCell><TableHelpHeader label="Intersection" explanation="Intersection concernée par l’alerte." /></TableCell>
            <TableCell><TableHelpHeader label="Alerte" explanation="Type et gravité du signalement." /></TableCell>
          </TableRow></TableHead><TableBody>{alertEvents.map((a, idx) => <TableRow key={String(a.idempotency_key ?? idx)}>
            <TableCell>{String(a.t ?? a.sim_time ?? "—")}</TableCell><TableCell>{String(a.intersection_id ?? "—")}</TableCell>
            <TableCell>{a.alert_type === "LOW_BOULEVARD_SPEED" ? "Vitesse faible" : a.alert_type === "FREQUENT_PHASE_CHANGES" ? "Changements fréquents de phase" : String(a.alert_type ?? "Alerte")} · {a.severity === "CRITICAL" ? "Critique" : "Attention"}</TableCell>
          </TableRow>)}{alertEvents.length === 0 && <TableRow><TableCell colSpan={3}>Aucune alerte reçue pour le moment.</TableCell></TableRow>}</TableBody></Table></Box>
        </CardContent></Card></Grid>
      </Grid>

    </Stack>
  );
}
