import { useEffect, useState } from "react";
import {
  Alert,
  Button,
  Card,
  CardContent,
  Chip,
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
  TextField,
  Typography,
} from "@mui/material";
import Plot from "../Plot";
import { frenchApiError, trafficApi, type Campaign, type CampaignDetails, type Scenario } from "../api";
import { MODE_COLORS, MODE_LABELS } from "../trafficTheme";
import { METRIC_EXPLANATIONS, METRIC_LABELS } from "../metricLabels";
import PageHeading from "../components/PageHeading";
import HelpTip from "../components/HelpTip";
import TableHelpHeader from "../components/TableHelpHeader";

export default function CampaignsPage() {
  const [scenarios, setScenarios] = useState<Scenario[]>([]);
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [selectedDetails, setSelectedDetails] = useState<CampaignDetails | null>(null);

  const [nom, setNom] = useState("Campagne d’évaluation");
  const [scenarioIds, setScenarioIds] = useState<string[]>(["casablanca_medium"]);
  const [seedsInput, setSeedsInput] = useState("42, 43, 44");
  const [steps, setSteps] = useState(600);
  const [errorMsg, setErrorMsg] = useState("");
  const [loading, setLoading] = useState(false);

  const refreshList = () => {
    setLoading(true);
    trafficApi.campaigns().then((res) => setCampaigns(res.data))
      .catch((err) => setErrorMsg(frenchApiError(err, "Impossible de charger les campagnes.")))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    trafficApi.scenarios().then((res) => setScenarios(res.data))
      .catch((err) => setErrorMsg(frenchApiError(err, "Impossible de charger les scénarios.")));
    refreshList();
  }, []);

  const launchCampaign = async () => {
    setErrorMsg("");
    const entries = seedsInput.split(",").map((s) => s.trim());
    const seeds = entries.map(Number);
    if (scenarioIds.length === 0 || !scenarios.some((s) => scenarioIds.includes(s.id))) {
      setErrorMsg("Sélectionnez au moins un scénario.");
      return;
    }
    if (seeds.length === 0 || seeds.some((n) => !Number.isInteger(n) || n < 0) || !Number.isInteger(steps) || steps <= 0) {
      setErrorMsg("Saisissez des graines entières positives ou nulles et une durée simulée supérieure à zéro.");
      return;
    }
    try {
      const res = await trafficApi.createCampaign({ nom, scenarioIds, seeds, steps });
      refreshList();
      loadDetails(res.data.id);
    } catch (err) {
      const detail = (err as { response?: { data?: { error?: string } } }).response?.data?.error;
      setErrorMsg(detail ?? frenchApiError(err, "Impossible de démarrer la campagne."));
    }
  };

  const loadDetails = (id: number) => {
    setErrorMsg("");
    trafficApi.campaign(id).then((res) => setSelectedDetails(res.data))
      .catch((err) => setErrorMsg(frenchApiError(err, "Impossible de charger la synthèse de cette campagne.")));
  };

  const fixedStats = selectedDetails?.summary?.FIXED ?? {};
  const mpStats = selectedDetails?.summary?.MAXPRESSURE ?? {};
  const metricKeys = Array.from(new Set([...Object.keys(fixedStats), ...Object.keys(mpStats)]));

  return (
    <Stack spacing={3}>
      <PageHeading
        title="Campagnes de simulation"
        description="Répétez les essais sur plusieurs graines pour observer des tendances plus stables."
        help="Une campagne enchaîne les simulations pour les scénarios et graines choisis. La synthèse présente la moyenne et l’écart-type de chaque indicateur par mode."
      />
      <Card>
        <CardContent>
          <Stack direction="row" spacing={0.75} alignItems="center" sx={{ mb: 2 }}>
            <Typography variant="h6">Préparer une campagne</Typography>
            <HelpTip label="Aide à la campagne" text="Choisissez un ou plusieurs scénarios, saisissez des graines entières séparées par des virgules et indiquez la durée simulée en secondes." />
          </Stack>
          <Stack direction={{ xs: "column", md: "row" }} spacing={2} flexWrap="wrap" alignItems={{ md: "center" }}>
            <TextField label="Nom de la campagne" title="Nom lisible pour retrouver cette série d’essais" size="small" value={nom} onChange={(e) => setNom(e.target.value)} />
            <FormControl size="small" sx={{ minWidth: 280 }} title="Choisissez les réseaux routiers à tester dans cette campagne">
              <InputLabel>Scénarios</InputLabel>
              <Select multiple value={scenarioIds} label="Scénarios" onChange={(e) => setScenarioIds(typeof e.target.value === "string" ? e.target.value.split(",") : e.target.value)}>
                {scenarios.map((s) => (
                  <MenuItem key={s.id} value={s.id}>{s.nom}</MenuItem>
                ))}
              </Select>
            </FormControl>
            <TextField label="Graines (séparées par des virgules)" title="Entiers séparés par des virgules ; chaque graine permet de répéter un essai avec des conditions reproductibles" size="small" value={seedsInput}
              onChange={(e) => setSeedsInput(e.target.value)} />
            <TextField label="Durée simulée (s)" title="Nombre entier de secondes simulées demandé pour chaque exécution, indépendant du temps réel" type="number" size="small" sx={{ width: 150 }} inputProps={{ min: 1, step: 1 }}
              value={steps} onChange={(e) => setSteps(Number(e.target.value))} />
            <Button variant="contained" title="Lance les simulations pour les scénarios et graines choisis" onClick={launchCampaign}>Démarrer la campagne</Button>
          </Stack>
          {errorMsg && <Alert severity="error" sx={{ mt: 2 }}>{errorMsg}</Alert>}
        </CardContent>
      </Card>

      <Card>
        <CardContent>
          <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1 }}>
            <Typography variant="h6">Campagnes</Typography>
            <Button size="small" title="Recharge la liste des campagnes" onClick={refreshList}>Actualiser</Button>
          </Stack>
          <TableContainer sx={{ overflowX: "auto" }}><Table size="small" sx={{ minWidth: 760 }}>
            <TableHead>
              <TableRow>
                <TableCell><TableHelpHeader label="ID" explanation="Numéro unique de cette campagne." /></TableCell>
                <TableCell><TableHelpHeader label="Nom" explanation="Nom choisi pour retrouver cette campagne dans la liste." /></TableCell>
                <TableCell><TableHelpHeader label="Scénarios" explanation="Réseaux routiers utilisés dans les simulations de la campagne." /></TableCell>
                <TableCell><TableHelpHeader label="Graines" explanation="Valeurs aléatoires utilisées pour répéter les essais dans des conditions reproductibles." /></TableCell>
                <TableCell><TableHelpHeader label="Durée simulée (s)" explanation="Durée demandée pour chaque simulation, en secondes simulées (s), et non en secondes réelles." /></TableCell>
                <TableCell><TableHelpHeader label="État" explanation="Progression de la campagne. Les résultats statistiques se complètent au fur et à mesure des exécutions terminées." /></TableCell>
                <TableCell align="right"><TableHelpHeader label="Détails" explanation="Ouvre les exécutions et la synthèse statistique de cette campagne." align="right" /></TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {campaigns.map((c) => (
                <TableRow key={c.id}>
                  <TableCell>#{c.id}</TableCell>
                  <TableCell>{c.nom}</TableCell>
                  <TableCell>{c.scenarioId}</TableCell>
                  <TableCell>{c.seedsCsv}</TableCell>
                  <TableCell>{c.steps}</TableCell>
                  <TableCell><Chip label={c.status} title="L’état de progression de cette campagne" size="small" /></TableCell>
                  <TableCell align="right">
                    <Button size="small" variant="outlined" title="Ouvre les simulations et les indicateurs de cette campagne" onClick={() => loadDetails(c.id)}>Consulter</Button>
                  </TableCell>
                </TableRow>
              ))}
              {campaigns.length === 0 && (
                <TableRow><TableCell colSpan={7}>{loading ? "Chargement des campagnes…" : "Aucune campagne enregistrée."}</TableCell></TableRow>
              )}
            </TableBody>
          </Table></TableContainer>
        </CardContent>
      </Card>

      {selectedDetails && (
        <Card>
          <CardContent>
            <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 2 }}>
              <Typography variant="h6">
                Synthèse de campagne : {selectedDetails.campaign.nom} ({selectedDetails.campaign.status})
              </Typography>
              <Button size="small" title="Recharge les résultats de cette campagne" onClick={() => loadDetails(selectedDetails.campaign.id)}>Actualiser</Button>
            </Stack>

            <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
              La moyenne résume les essais ; l’écart-type indique leur dispersion. Les barres d’erreur représentent cette variabilité.
            </Typography>

            <TableContainer sx={{ overflowX: "auto", mb: 3 }}><Table size="small" sx={{ minWidth: 620 }}>
              <TableHead>
                <TableRow>
                  <TableCell><TableHelpHeader label="Indicateur" explanation="Mesure de circulation calculée sur les simulations terminées. Son unité est indiquée dans son nom." /></TableCell>
                  <TableCell align="right"><TableHelpHeader label="Feu fixe, moyenne ± écart-type" explanation="Moyenne des essais Feu fixe, suivie de ± l’écart-type qui décrit leur dispersion. n indique le nombre d’essais pris en compte." align="right" /></TableCell>
                  <TableCell align="right"><TableHelpHeader label="Max-Pressure, moyenne ± écart-type" explanation="Moyenne des essais Max-Pressure, suivie de ± l’écart-type qui décrit leur dispersion. n indique le nombre d’essais pris en compte." align="right" /></TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {metricKeys.map((k) => (
                  <TableRow key={k}>
                    <TableCell title={METRIC_EXPLANATIONS[k] ?? "Mesure de circulation calculée à partir des simulations terminées."}>{METRIC_LABELS[k] ?? k}</TableCell>
                    <TableCell align="right">
                      {fixedStats[k] ? `${fixedStats[k].mean} ± ${fixedStats[k].stdDev} (n=${fixedStats[k].count})` : "—"}
                    </TableCell>
                    <TableCell align="right">
                      {mpStats[k] ? `${mpStats[k].mean} ± ${mpStats[k].stdDev} (n=${mpStats[k].count})` : "—"}
                    </TableCell>
                  </TableRow>
                ))}
                {metricKeys.length === 0 && (
                  <TableRow><TableCell colSpan={3}>En attente de simulations terminées et complètes…</TableCell></TableRow>
                )}
              </TableBody>
            </Table></TableContainer>

            {metricKeys.length > 0 && (
              <Plot
                data={[
                  {
                  x: metricKeys.map((k) => METRIC_LABELS[k] ?? k),
                    y: metricKeys.map((k) => fixedStats[k]?.mean ?? 0),
                    error_y: { type: "data", array: metricKeys.map((k) => fixedStats[k]?.stdDev ?? 0), visible: true },
                    type: "bar",
                    name: MODE_LABELS.FIXED,
                    marker: { color: MODE_COLORS.FIXED },
                    hovertemplate: "<b>Mode : %{fullData.name}</b><br>Indicateur : %{x}<br>Moyenne : %{y:.3f}<br>Écart-type : ±%{error_y.array:.3f}<extra></extra>",
                  },
                  {
                    x: metricKeys.map((k) => METRIC_LABELS[k] ?? k),
                    y: metricKeys.map((k) => mpStats[k]?.mean ?? 0),
                    error_y: { type: "data", array: metricKeys.map((k) => mpStats[k]?.stdDev ?? 0), visible: true },
                    type: "bar",
                    name: MODE_LABELS.MAXPRESSURE,
                    marker: { color: MODE_COLORS.MAXPRESSURE },
                    hovertemplate: "<b>Mode : %{fullData.name}</b><br>Indicateur : %{x}<br>Moyenne : %{y:.3f}<br>Écart-type : ±%{error_y.array:.3f}<extra></extra>",
                  },
                ]}
                layout={{
                  title: "Moyenne et écart-type par mode",
                  xaxis: { title: "Indicateur" },
                  yaxis: { title: "Valeur (unité selon l’indicateur)" },
                  barmode: "group",
                  autosize: true,
                  margin: { l: 55, r: 20, t: 45, b: 85 },
                }}
                style={{ width: "100%", height: "360px" }}
                useResizeHandler
              />
            )}
          </CardContent>
        </Card>
      )}
    </Stack>
  );
}
