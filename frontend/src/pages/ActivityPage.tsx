import { useEffect, useState } from "react";
import { Alert, Button, Paper, Stack, Table, TableBody, TableCell, TableHead, TableRow, Typography } from "@mui/material";
import { trafficApi, type ActivityLog } from "../api";
import PageHeading from "../components/PageHeading";
const labels:Record<string,string>={ACCOUNT_CREATED:"Compte créé",LOGIN:"Connexion réussie",LOGOUT:"Déconnexion",SIMULATION_STARTED:"Simulation lancée",SIMULATION_STOPPED:"Simulation arrêtée"};
export default function ActivityPage(){
 const [rows,setRows]=useState<ActivityLog[]>([]); const [error,setError]=useState("");
 useEffect(()=>{trafficApi.activity().then(r=>setRows(r.data.content)).catch(()=>setError("Impossible de charger l’activité du compte."));},[]);
 return <Stack spacing={2}><PageHeading title="Activité du compte" description="Consultez les connexions et événements enregistrés pour votre compte." help="Cette page conserve la création du compte, les connexions/déconnexions explicites et les lancements/arrêts de simulation. Les échecs de connexion ne sont pas associés à un compte dans le journal."/><Paper sx={{p:2,overflowX:"auto"}}>
 {error&&<Alert severity="error">{error}</Alert>}{!error&&!rows.length&&<Typography color="text.secondary">Aucune activité enregistrée.</Typography>}
 {!!rows.length&&<Table size="small"><TableHead><TableRow><TableCell>Événement</TableCell><TableCell>Date et heure</TableCell><TableCell>Détail</TableCell></TableRow></TableHead><TableBody>{rows.map(r=><TableRow key={r.id}><TableCell>{labels[r.eventType]??r.eventType}</TableCell><TableCell>{new Date(r.occurredAt).toLocaleString("fr-FR")}</TableCell><TableCell>{r.details??"—"}</TableCell></TableRow>)}</TableBody></Table>}
 </Paper></Stack>;
}
