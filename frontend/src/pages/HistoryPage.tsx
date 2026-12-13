import { useEffect, useState } from "react";
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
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
import { frenchApiError, trafficApi, type SimulationRun } from "../api";
import PageHeading from "../components/PageHeading";
import HelpTip from "../components/HelpTip";
import { MODE_COLORS } from "../trafficTheme";
import TableHelpHeader from "../components/TableHelpHeader";

export default function HistoryPage() {
  const [runs, setRuns] = useState<SimulationRun[]>([]);
  const [page, setPage] = useState(0);
  const [totalPages, setTotalPages] = useState(0);
  const [errorMsg, setErrorMsg] = useState("");
  const [loading, setLoading] = useState(false);
  const [filter, setFilter] = useState("");

  const load = (p: number) => {
    setLoading(true);
    setErrorMsg("");
    trafficApi.simulations(p, 15)
      .then((res) => {
        setRuns(res.data.content);
        setPage(res.data.number);
        setTotalPages(res.data.totalPages);
      })
      .catch((err) => setErrorMsg(frenchApiError(err, "Impossible de charger l’historique.")))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load(0);
  }, []);

  const stopRun = async (id: number) => {
    try {
      await trafficApi.stop(id);
      load(page);
    } catch (err) {
      setErrorMsg(frenchApiError(err, "Impossible d’arrêter cette simulation."));
    }
  };

  return (
    <Stack spacing={3}>
      <PageHeading
        title="Historique des simulations"
        description="Retrouvez une exécution, affinez la liste et rouvrez son analyse en un clic."
        help="L’historique est paginé. Le filtre recherche dans la page chargée par scénario, mode ou état. Une simulation terminée peut être rouverte pour analyser ses données."
      />
    <Card>
      <CardContent>
        <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 2 }}>
          <Stack direction="row" spacing={0.75} alignItems="center">
            <Typography variant="h6">Exécutions enregistrées</Typography>
            <HelpTip label="Aide sur les états" text="EN_PREPARATION : démarrage · EN_COURS : simulation active · TERMINEE : fin normale · ARRETEE : arrêt manuel · EN_ERREUR : échec." />
          </Stack>
          <Button size="small" title="Recharge la page d’historique actuelle" onClick={() => load(page)}>Actualiser</Button>
        </Stack>
        <TextField size="small" label="Filtrer par scénario, mode ou état" title="Le filtre s’applique aux simulations visibles sur cette page" value={filter} onChange={(e) => setFilter(e.target.value)} sx={{ mb: 2, width: { xs: "100%", sm: 360 } }} />
        {errorMsg && <Alert severity="error" sx={{ mb: 2 }}>{errorMsg}</Alert>}
        <Box sx={{ overflowX: "auto", width: "100%" }}><Table size="small" sx={{ minWidth: 900 }}>
          <TableHead>
            <TableRow>
              <TableCell><TableHelpHeader label="ID" explanation="Numéro unique attribué à cette exécution, utile pour la retrouver et ouvrir son analyse." /></TableCell>
              <TableCell><TableHelpHeader label="Scénario" explanation="Réseau routier et demande de trafic utilisés pendant la simulation." /></TableCell>
              <TableCell><TableHelpHeader label="Mode" explanation="Règle de commande des feux : cycle prédéfini (Feu fixe) ou phases choisies selon les files (Max-Pressure)." /></TableCell>
              <TableCell><TableHelpHeader label="Graine" explanation="Valeur entière qui fixe l’aléatoire de la simulation afin de pouvoir rejouer les mêmes conditions." /></TableCell>
              <TableCell><Stack direction="row" spacing={0.5} alignItems="center">État<HelpTip label="Aide sur l’état" text="Le libellé accompagne toujours la couleur : préparation, en cours, terminée, arrêtée ou en erreur." /></Stack></TableCell>
              <TableCell><TableHelpHeader label="Durée simulée (s)" explanation="Nombre de secondes simulées effectuées sur le temps demandé. Ce n’est pas la durée réelle passée devant l’écran." /></TableCell>
              <TableCell><TableHelpHeader label="Complète" explanation="Oui signifie que l’exécution a atteint la durée demandée et que ses données peuvent être comparées." /></TableCell>
              <TableCell><TableHelpHeader label="Début" explanation="Date et heure réelles auxquelles l’exécution a commencé, à distinguer du temps simulé." /></TableCell>
              <TableCell><TableHelpHeader label="Fin" explanation="Date et heure réelles auxquelles l’exécution s’est terminée ou a été arrêtée." /></TableCell>
              <TableCell align="right"><TableHelpHeader label="Actions" explanation="Rouvrir l’analyse de cette exécution ou arrêter une simulation encore active." align="right" /></TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {runs.filter((r) => `${r.scenarioId} ${r.controller} ${r.state ?? r.status}`.toLowerCase().includes(filter.toLowerCase())).map((r) => (
              <TableRow key={r.runId}>
                <TableCell>#{r.runId}</TableCell>
                <TableCell>{r.scenarioId ?? "—"}</TableCell>
                <TableCell><Chip label={r.controller === "FIXED" ? "Feu fixe" : "Max-Pressure"} size="small" variant="outlined" sx={{ color: MODE_COLORS[r.controller], borderColor: MODE_COLORS[r.controller] }} /></TableCell>
                <TableCell>{r.seed ?? "—"}</TableCell>
                <TableCell><Chip label={r.state ?? r.status} title="Le texte de l’état précise le sens de la couleur." size="small" color={r.state === "TERMINEE" || r.state === "EN_COURS" ? "success" : r.state === "EN_PREPARATION" ? "warning" : r.state === "EN_ERREUR" ? "error" : "default"} /></TableCell>
                <TableCell>{r.stepsCompleted ?? 0} / {r.stepsRequested ?? "—"}</TableCell>
                <TableCell>
                  <Chip
                    label={r.complete ? "Oui" : "Non"}
                    color={r.complete ? "success" : "default"}
                    size="small"
                  />
                </TableCell>
                <TableCell>{r.startedAt ? new Date(r.startedAt).toLocaleString("fr-FR") : "—"}</TableCell>
                <TableCell>{r.finishedAt ? new Date(r.finishedAt).toLocaleString("fr-FR") : "—"}</TableCell>
                <TableCell align="right">
                  <Stack direction="row" spacing={1} justifyContent="flex-end">
                    <Button component={RouterLink} to={`/analysis/${r.runId}`} size="small" variant="outlined" title="Ouvre les courbes et les indicateurs de cette simulation">
                      Rouvrir l’analyse
                    </Button>
                    {(r.state === "EN_COURS" || r.state === "EN_PREPARATION") && (
                      <Button size="small" color="error" title="Interrompt cette simulation en cours" onClick={() => stopRun(r.runId)}>
                        Arrêter
                      </Button>
                    )}
                  </Stack>
                </TableCell>
              </TableRow>
            ))}
            {!loading && runs.filter((r) => `${r.scenarioId} ${r.controller} ${r.state ?? r.status}`.toLowerCase().includes(filter.toLowerCase())).length === 0 && (
              <TableRow><TableCell colSpan={10}>{filter ? "Aucun résultat ne correspond au filtre." : "Aucune simulation enregistrée."}</TableCell></TableRow>
            )}
            {loading && <TableRow><TableCell colSpan={10}>Chargement de l’historique…</TableCell></TableRow>}
          </TableBody>
        </Table></Box>
        <Stack direction="row" spacing={2} justifyContent="flex-end" sx={{ mt: 2 }}>
            <Button title="Afficher la page précédente" disabled={page <= 0} onClick={() => load(page - 1)}>Précédent</Button>
          <Typography sx={{ alignSelf: "center" }}>
            Page {totalPages === 0 ? 0 : page + 1} / {totalPages}
          </Typography>
          <Button title="Afficher la page suivante" disabled={page + 1 >= totalPages} onClick={() => load(page + 1)}>Suivant</Button>
        </Stack>
      </CardContent>
    </Card>
    </Stack>
  );
}
