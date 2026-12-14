import { useCallback, useEffect, useState } from "react";
import { Alert, Button, Paper, Stack, Table, TableBody, TableCell, TableHead, TableRow, Typography } from "@mui/material";
import { trafficApi, type AdminActivity, type AnalystAccount } from "../api";
import PageHeading from "../components/PageHeading";
const labels:Record<string,string>={ACCOUNT_CREATED:"Compte créé",LOGIN:"Connexion réussie",LOGOUT:"Déconnexion",SIMULATION_STARTED:"Simulation lancée",SIMULATION_STOPPED:"Simulation arrêtée"};
export default function AdminPage(){
 const [users,setUsers]=useState<AnalystAccount[]>([]); const [events,setEvents]=useState<AdminActivity[]>([]); const [error,setError]=useState("");
 const [loading,setLoading]=useState(true); const [page,setPage]=useState(0); const [totalPages,setTotalPages]=useState(0);
 const loadPage=useCallback(async (requestedPage:number)=>{
  setLoading(true); setError("");
  try {
   const [u,a]=await Promise.all([trafficApi.adminUsers(),trafficApi.adminActivity(requestedPage)]);
   setUsers(u.data); setEvents(a.data.content); setPage(a.data.number); setTotalPages(a.data.totalPages);
  } catch { setError("Impossible de charger les données d’administration. Vérifiez la connexion et vos droits administrateur."); }
  finally { setLoading(false); }
 },[]);
 useEffect(()=>{void loadPage(0);},[loadPage]);
 return <Stack spacing={3}><PageHeading title="Administration" description="Comptes Analyste et événements enregistrés pour tous les comptes." help="Accès réservé à l’adresse configurée comme administrateur. Le journal comprend les créations de compte, connexions/déconnexions explicites, lancements et arrêts de simulation enregistrés depuis l’activation correspondante."/>
 {error&&<Alert severity="error">{error}</Alert>}
 <Paper sx={{p:2,overflowX:"auto"}}><Typography variant="h6" sx={{mb:1}}>Comptes ({users.length})</Typography>{loading&&!users.length?<Typography color="text.secondary">Chargement des comptes…</Typography>:users.length===0&&!error?<Typography color="text.secondary">Aucun compte enregistré.</Typography>:<Table size="small"><TableHead><TableRow><TableCell>Nom</TableCell><TableCell>E-mail</TableCell><TableCell>Rôle</TableCell></TableRow></TableHead><TableBody>{users.map(u=><TableRow key={u.id}><TableCell>{u.displayName}</TableCell><TableCell>{u.email}</TableCell><TableCell>{u.role==="ADMIN"?"Administrateur":"Analyste"}</TableCell></TableRow>)}</TableBody></Table>}</Paper>
 <Paper sx={{p:2,overflowX:"auto"}}><Typography variant="h6" sx={{mb:1}}>Activité des comptes</Typography>{loading?<Typography color="text.secondary">Chargement du journal…</Typography>:!events.length&&!error?<Typography color="text.secondary">Aucun événement enregistré.</Typography>:events.length>0&&<><Table size="small"><TableHead><TableRow><TableCell>Compte</TableCell><TableCell>Événement</TableCell><TableCell>Date et heure</TableCell><TableCell>Détail</TableCell></TableRow></TableHead><TableBody>{events.map(e=><TableRow key={e.id}><TableCell>{users.find(u=>u.id===e.analystId)?.displayName ?? "Compte supprimé"} · {users.find(u=>u.id===e.analystId)?.email ?? ""}</TableCell><TableCell>{labels[e.eventType]??e.eventType}</TableCell><TableCell>{new Date(e.occurredAt).toLocaleString("fr-FR")}</TableCell><TableCell>{e.details??"—"}</TableCell></TableRow>)}</TableBody></Table><Stack direction="row" alignItems="center" justifyContent="space-between" sx={{mt:2}}><Button onClick={()=>void loadPage(page-1)} disabled={loading||page<=0}>Page précédente</Button><Typography aria-live="polite">Page {page+1} sur {Math.max(totalPages,1)}</Typography><Button onClick={()=>void loadPage(page+1)} disabled={loading||page+1>=totalPages}>Page suivante</Button></Stack></>}</Paper></Stack>;
}
