import { useEffect, useState } from "react";
import {
  Alert,
  Button,
  Card,
  CardContent,
  FormControl,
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
import Plot from "../Plot";
import { frenchApiError, trafficApi, type ComparisonResponse, type SimulationRun } from "../api";
import { MODE_COLORS, MODE_LABELS } from "../trafficTheme";
import { METRIC_EXPLANATIONS, METRIC_LABELS } from "../metricLabels";
import PageHeading from "../components/PageHeading";
import HelpTip from "../components/HelpTip";
import TableHelpHeader from "../components/TableHelpHeader";

export default function ComparisonPage() {
  const [runs, setRuns] = useState<SimulationRun[]>([]);
  const [firstId, setFirstId] = useState<number | "">("");
  const [secondId, setSecondId] = useState<number | "">("");
  const [result, setResult] = useState<ComparisonResponse | null>(null);
  const [errorMsg, setErrorMsg] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let disposed = false;
    const load = async () => {
      const firstPage = await trafficApi.simulations(0, 100);
      const remainingPages = await Promise.all(
        Array.from({ length: Math.max(0, firstPage.data.totalPages - 1) }, (_, index) => trafficApi.simulations(index + 1, 100)),
      );
      if (disposed) return;
      const allRuns = [firstPage, ...remainingPages].flatMap((page) => page.data.content);
      setRuns(allRuns);
      const eligible = allRuns.filter((r) => r.state === "TERMINEE" && r.complete);
      const fixedRuns = eligible.filter((r) => r.controller === "FIXED");
      const fixed = fixedRuns.find((r) => eligible.some((other) =>
        other.controller === "MAXPRESSURE" &&
        other.scenarioId === r.scenarioId &&
        other.seed === r.seed &&
        other.stepsRequested === r.stepsRequested,
      )) ?? fixedRuns[0];
      const mp = eligible.find(
        (r) =>
          r.controller === "MAXPRESSURE" &&
          fixed &&
          r.scenarioId === fixed.scenarioId &&
          r.seed === fixed.seed &&
          r.stepsRequested === fixed.stepsRequested,
      );
      if (fixed) setFirstId(fixed.runId);
      if (mp) setSecondId(mp.runId);
    };
    void load().catch((err) => { if (!disposed) setErrorMsg(frenchApiError(err, "Impossible de charger les simulations terminées.")); })
      .finally(() => { if (!disposed) setLoading(false); });
    return () => { disposed = true; };
  }, []);

  const fixedRuns = runs.filter((run) => run.controller === "FIXED" && run.state === "TERMINEE" && run.complete);
  const selectedFixed = fixedRuns.find((run) => run.runId === firstId);
  const sameParameters = (run: SimulationRun) =>
    selectedFixed && run.scenarioId === selectedFixed.scenarioId &&
    run.seed === selectedFixed.seed && run.stepsRequested === selectedFixed.stepsRequested;
  const matchingPressure = runs.filter((run) =>
    run.controller === "MAXPRESSURE" && run.state === "TERMINEE" && run.complete && sameParameters(run),
  );
  const unavailablePressure = runs.filter((run) => run.controller === "MAXPRESSURE" && sameParameters(run) &&
    (run.state !== "TERMINEE" || !run.complete));

  const compare = async () => {
    if (firstId === "" || secondId === "") {
      setErrorMsg("Sélectionnez deux simulations terminées et complètes.");
      return;
    }
    const first = runs.find((run) => run.runId === firstId);
    const second = runs.find((run) => run.runId === secondId);
    if (!first || !second || first.runId === second.runId) {
      setErrorMsg("Choisissez deux simulations différentes.");
      return;
    }
    if (first.state !== "TERMINEE" || second.state !== "TERMINEE" || !first.complete || !second.complete) {
      setErrorMsg("La comparaison exige deux simulations terminées et complètes.");
      return;
    }
    if (first.scenarioId !== second.scenarioId || first.seed !== second.seed || first.stepsRequested !== second.stepsRequested) {
      setErrorMsg("Les simulations doivent avoir le même scénario, la même graine et la même durée simulée.");
      return;
    }
    if (first.controller === second.controller) {
      setErrorMsg("Choisissez une simulation Feu fixe et une simulation Max-Pressure.");
      return;
    }
    setErrorMsg("");
    setResult(null);
    try {
      const res = await trafficApi.compare(firstId, secondId);
      setResult(res.data);
    } catch (err) {
      const detail = (err as { response?: { data?: { error?: string } } }).response?.data?.error;
      setErrorMsg(detail ?? frenchApiError(err, "La comparaison n’a pas pu être chargée."));
    }
  };

  const metricKeys = result ? Object.keys(result.gaps) : [];

  return (
    <Stack spacing={3}>
      <PageHeading
        title="Comparaison des modes"
        description="Mettez Feu fixe et Max-Pressure en regard, à scénario, graine et durée identiques."
        help="Seules les simulations terminées et complètes sont proposées. Il faut deux modes différents avec le même scénario, la même graine et la même durée simulée."
      />
      <Card>
        <CardContent>
          <Stack direction="row" spacing={0.75} alignItems="center" sx={{ mb: 2 }}>
            <Typography variant="h6">Choisir les deux exécutions</Typography>
            <HelpTip label="Aide à la comparaison" text="Sélectionnez une exécution Feu fixe et une Max-Pressure avec le même scénario, la même graine et la même durée. L’écart absolu est Max-Pressure moins Feu fixe." />
          </Stack>
          <Stack direction={{ xs: "column", md: "row" }} spacing={2} alignItems={{ md: "center" }}>
            <FormControl size="small" sx={{ minWidth: 280 }} title="Choisissez une exécution Feu fixe terminée et complète">
              <InputLabel>Première simulation</InputLabel>
              <Select value={firstId} label="Première simulation" onChange={(e) => {
                setFirstId(Number(e.target.value));
                setSecondId("");
                setResult(null);
                setErrorMsg("");
              }}>
                {fixedRuns.map((r) => (
                  <MenuItem key={r.runId} value={r.runId}>
                    #{r.runId} · {r.scenarioId} · Feu fixe · graine {r.seed} ({r.stepsRequested} s)
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
            <FormControl size="small" sx={{ minWidth: 280 }} title="Choisissez une exécution Max-Pressure terminée et complète avec le même scénario, la même graine et la même durée">
              <InputLabel>Deuxième simulation</InputLabel>
              <Select value={secondId} label="Deuxième simulation" disabled={!selectedFixed} onChange={(e) => {
                setSecondId(Number(e.target.value));
                setResult(null);
                setErrorMsg("");
              }}>
                {matchingPressure.map((r) => (
                  <MenuItem key={r.runId} value={r.runId}>
                    #{r.runId} · {r.scenarioId} · Max-Pressure · graine {r.seed} ({r.stepsRequested} s)
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
              <Button variant="contained" title="Vérifie les conditions puis calcule les écarts entre modes" onClick={compare} disabled={!selectedFixed || secondId === ""}>
              Comparer
            </Button>
          </Stack>
          {errorMsg && <Alert severity="error" sx={{ mt: 2 }}>{errorMsg}</Alert>}
          {loading && <Typography sx={{ mt: 2 }} color="text.secondary">Chargement des simulations compatibles…</Typography>}
          {!loading && fixedRuns.length === 0 && <Alert severity="info" sx={{ mt: 2 }}>Aucune simulation Feu fixe terminée et complète. Terminez une exécution Feu fixe pour commencer une comparaison.</Alert>}
          {!loading && selectedFixed && matchingPressure.length === 0 && (
            <Alert severity="info" sx={{ mt: 2 }}>
              {unavailablePressure.length > 0
                ? `La simulation Max-Pressure #${unavailablePressure[0].runId} utilise les mêmes paramètres, mais ${unavailablePressure[0].state === "TERMINEE" ? "ses résultats sont incomplets" : "elle n’est pas terminée"}. Elle ne peut pas encore être comparée.`
                : `Aucune simulation Max-Pressure comparable. Lancez ce mode avec le scénario ${selectedFixed.scenarioId}, la graine ${selectedFixed.seed} et une durée de ${selectedFixed.stepsRequested} s.`}
            </Alert>
          )}
        </CardContent>
      </Card>

      {result && (
        <>
          <Card>
            <CardContent>
              <Typography variant="subtitle1" gutterBottom>
                Scénario : <strong>{result.scenarioId}</strong> · Graine : <strong>{result.seed}</strong> · Durée simulée : <strong>{result.steps} s</strong>
              </Typography>
              <TableContainer sx={{ overflowX: "auto" }}><Table size="small" sx={{ minWidth: 720 }}>
                <TableHead>
                  <TableRow>
                    <TableCell><TableHelpHeader label="Indicateur" explanation="Mesure de circulation comparée. L’unité est donnée dans le nom de l’indicateur." /></TableCell>
                    <TableCell align="right"><TableHelpHeader label={`Feu fixe (#${result.fixed.simulation.runId})`} explanation="Valeur de l’indicateur pour l’exécution avec un cycle de feux prédéfini." align="right" /></TableCell>
                    <TableCell align="right"><TableHelpHeader label={`Max-Pressure (#${result.maxPressure.simulation.runId})`} explanation="Valeur de l’indicateur pour l’exécution dont les phases s’adaptent aux files." align="right" /></TableCell>
                    <TableCell align="right"><TableHelpHeader label="Écart absolu" explanation="Différence en unité de l’indicateur : valeur Max-Pressure moins valeur Feu fixe. Un résultat négatif signifie une valeur plus faible avec Max-Pressure." align="right" /></TableCell>
                    <TableCell align="right"><TableHelpHeader label="Écart relatif" explanation="Écart absolu divisé par la valeur Feu fixe, exprimé en pourcentage. Non calculable lorsque Feu fixe vaut zéro." align="right" /></TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {metricKeys.map((key) => {
                    const g = result.gaps[key];
                    return (
                      <TableRow key={key}>
                        <TableCell title={METRIC_EXPLANATIONS[key] ?? "Mesure de circulation comparée entre les deux simulations."}>{METRIC_LABELS[key] ?? key}</TableCell>
                        <TableCell align="right">{g.fixedValue ?? "—"}</TableCell>
                        <TableCell align="right">{g.maxPressureValue ?? "—"}</TableCell>
                        <TableCell align="right">{g.absoluteGap ?? "—"}</TableCell>
                        <TableCell align="right">
                          {g.relativeGap !== null ? `${(g.relativeGap * 100).toFixed(1)}%` : g.fixedValue === 0 ? "Non calculable (Feu fixe = 0)" : "—"}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table></TableContainer>
            </CardContent>
          </Card>

          <Card>
            <CardContent>
              <Stack direction="row" spacing={0.75} alignItems="center" sx={{ mb: 1 }}>
                <Typography variant="h6">Résultats comparés</Typography>
                <HelpTip label="Aide à la lecture des écarts" text="Pour chaque indicateur, l’écart absolu = Max-Pressure − Feu fixe. L’écart relatif rapporte cet écart à Feu fixe ; il n’est pas calculable si Feu fixe vaut zéro." />
              </Stack>
              <Plot
                data={[
                  {
                    x: metricKeys.map((k) => METRIC_LABELS[k] ?? k),
                    y: metricKeys.map((k) => result.gaps[k].fixedValue ?? 0),
                    type: "bar",
                    name: MODE_LABELS.FIXED,
                    marker: { color: MODE_COLORS.FIXED },
                    hovertemplate: "<b>Mode : %{fullData.name}</b><br>Indicateur : %{x}<br>Valeur : %{y:.3f}<extra></extra>",
                  },
                  {
                    x: metricKeys.map((k) => METRIC_LABELS[k] ?? k),
                    y: metricKeys.map((k) => result.gaps[k].maxPressureValue ?? 0),
                    type: "bar",
                    name: MODE_LABELS.MAXPRESSURE,
                    marker: { color: MODE_COLORS.MAXPRESSURE },
                    hovertemplate: "<b>Mode : %{fullData.name}</b><br>Indicateur : %{x}<br>Valeur : %{y:.3f}<extra></extra>",
                  },
                ]}
                layout={{
                  title: "Comparaison des indicateurs de circulation",
                  xaxis: { title: "Indicateur" },
                  yaxis: { title: "Valeur (unité selon l’indicateur)" },
                  barmode: "group",
                  autosize: true,
                  margin: { l: 55, r: 20, t: 45, b: 95 },
                }}
                style={{ width: "100%", height: "380px" }}
                useResizeHandler
              />
            </CardContent>
          </Card>
        </>
      )}
    </Stack>
  );
}
