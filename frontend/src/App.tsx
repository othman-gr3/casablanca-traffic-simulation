import { useEffect, useState } from "react";
import { AppBar, Box, Button, Chip, CircularProgress, Container, Stack, Tab, Tabs, Toolbar, Typography } from "@mui/material";
import { Link as RouterLink, Navigate, Route, Routes, useLocation } from "react-router-dom";
import LiveDashboardPage from "./pages/LiveDashboardPage";
import AnalysisPage from "./pages/AnalysisPage";
import HistoryPage from "./pages/HistoryPage";
import ComparisonPage from "./pages/ComparisonPage";
import CampaignsPage from "./pages/CampaignsPage";
import ErrorBoundary from "./components/ErrorBoundary";
import { trafficApi, type AnalystAccount, type AuthResponse, type SimulationRun } from "./api";
import TrafficLogo from "./components/TrafficLogo";
import AuthPage from "./pages/AuthPage";
import ActivityPage from "./pages/ActivityPage";
import AdminPage from "./pages/AdminPage";

function activeTab(pathname: string): string {
  if (pathname.startsWith("/analysis")) return "/analysis";
  if (pathname.startsWith("/history")) return "/history";
  if (pathname.startsWith("/comparison")) return "/comparison";
  if (pathname.startsWith("/campaigns")) return "/campaigns";
  if (pathname.startsWith("/activity")) return "/activity";
  if (pathname.startsWith("/admin")) return "/admin";
  return "/";
}

export default function App() {
  const location = useLocation();
  const [analyst, setAnalyst] = useState<AnalystAccount | null>(null);
  const [sessionToken, setSessionToken] = useState(() => sessionStorage.getItem("traffic_access_token"));
  const [authLoading, setAuthLoading] = useState(true);
  const [currentRun, setCurrentRun] = useState<SimulationRun | null>(null);

  useEffect(() => {
    if (!sessionToken) {
      setAnalyst(null);
      setAuthLoading(false);
      return undefined;
    }
    let disposed = false;
    setAuthLoading(true);
    trafficApi.me().then(({ data }) => { if (!disposed) setAnalyst(data); })
      .catch(() => {
        sessionStorage.removeItem("traffic_access_token");
        if (!disposed) { setSessionToken(null); setAnalyst(null); }
      })
      .finally(() => { if (!disposed) setAuthLoading(false); });
    return () => { disposed = true; };
  }, [sessionToken]);

  useEffect(() => {
    const expireSession = () => {
      sessionStorage.removeItem("traffic_access_token");
      setSessionToken(null);
      setAnalyst(null);
      setCurrentRun(null);
      setAuthLoading(false);
    };
    window.addEventListener("traffic:session-expired", expireSession);
    return () => window.removeEventListener("traffic:session-expired", expireSession);
  }, []);

  const onAuthenticated = (response: AuthResponse) => {
    sessionStorage.setItem("traffic_access_token", response.token);
    setSessionToken(response.token);
    setAnalyst(response.analyst);
  };

  const logout = () => {
    void trafficApi.logout().catch(() => undefined);
    sessionStorage.removeItem("traffic_access_token");
    setSessionToken(null);
    setAnalyst(null);
    setCurrentRun(null);
  };

  useEffect(() => {
    if (!analyst) return undefined;
    let disposed = false;
    const refresh = () => trafficApi.simulations(0, 5).then(({ data }) => {
      if (!disposed) setCurrentRun(data.content.find((run) => run.state === "EN_COURS" || run.state === "EN_PREPARATION") ?? null);
    }).catch(() => undefined);
    void refresh();
    const timer = window.setInterval(() => void refresh(), 3000);
    return () => { disposed = true; window.clearInterval(timer); };
  }, [analyst?.id]);

  if (authLoading) {
    return <Box sx={{ minHeight: "100vh", display: "grid", placeItems: "center", bgcolor: "#f4f7f4" }}><CircularProgress aria-label="Vérification de la session" /></Box>;
  }
  if (!analyst) return <Box sx={{ minHeight: "100vh", bgcolor: "#f4f7f4" }}><AuthPage onAuthenticated={onAuthenticated} /></Box>;

  return (
    <Box sx={{ minHeight: "100vh", bgcolor: "#f4f7f4" }}>
      <AppBar position="static" color="default" elevation={0} sx={{ borderBottom: "1px solid #d9e4dc", borderTop: "4px solid #26734d" }}>
        <Toolbar sx={{ minHeight: { xs: "auto", md: 76 }, py: { xs: 1.5, md: 1 }, flexWrap: "wrap", gap: 1.5 }}>
          <Box sx={{ mr: { xs: 0, md: 2 } }}><TrafficLogo key={location.pathname} /></Box>
          {currentRun && <Chip size="small" color={currentRun.state === "EN_COURS" ? "success" : "warning"} label={`Simulation #${currentRun.runId} — ${currentRun.state === "EN_COURS" ? "En cours" : "En préparation"}`} title="État de la simulation active. Le temps affiché dans le tableau est le temps simulé." sx={{ mr: 1 }} />}
          <Tabs value={activeTab(location.pathname)} aria-label="Navigation principale" variant="scrollable" scrollButtons="auto" sx={{ flex: 1 }}>
            <Tab label="Lancement et direct" title="Choisir un scénario, démarrer ou arrêter, puis suivre le trafic simulé." value="/" component={RouterLink} to="/" />
            <Tab label="Analyse véhicule" title="Explorer la vitesse, le trajet, l’attente et les phases d’une simulation." value="/analysis" component={RouterLink} to="/analysis" />
            <Tab label="Historique" title="Filtrer les simulations enregistrées et rouvrir leur analyse." value="/history" component={RouterLink} to="/history" />
            <Tab label="Comparaison" title="Comparer deux simulations terminées, complètes et réalisées dans les mêmes conditions." value="/comparison" component={RouterLink} to="/comparison" />
            <Tab label="Campagne" title="Lancer plusieurs simulations et consulter les moyennes et écarts-types." value="/campaigns" component={RouterLink} to="/campaigns" />
            <Tab label="Activité" title="Consulter les événements enregistrés pour ce compte." value="/activity" component={RouterLink} to="/activity" />
            {analyst.role === "ADMIN" && <Tab label="Administration" title="Consulter les comptes et leur activité." value="/admin" component={RouterLink} to="/admin" />}
          </Tabs>
          <Stack direction="row" spacing={1} alignItems="center">
            <Typography variant="body2" color="text.secondary">{analyst.displayName}</Typography>
            <Button size="small" onClick={logout}>Se déconnecter</Button>
          </Stack>
        </Toolbar>
      </AppBar>
      <Box
        key={location.pathname}
        aria-hidden="true"
        sx={{
          position: "fixed",
          inset: 0,
          zIndex: 1400,
          display: "grid",
          placeItems: "center",
          bgcolor: "#f4f7f4",
          pointerEvents: "none",
          animation: "pageLogoSlide 760ms cubic-bezier(.7,0,.25,1) both",
          "@keyframes pageLogoSlide": {
            "0%": { transform: "translateX(-100%)" },
            "18%": { transform: "translateX(0)" },
            "72%": { transform: "translateX(0)" },
            "100%": { transform: "translateX(100%)" },
          },
          "@media (prefers-reduced-motion: reduce)": { display: "none" },
        }}
      >
        <Box sx={{ textAlign: "center", animation: "pageLogoPop 760ms ease both", "@keyframes pageLogoPop": { "0%, 100%": { opacity: 0, transform: "scale(.72)" }, "25%, 68%": { opacity: 1, transform: "scale(1)" } } }}>
          <Box sx={{ width: 84, height: 128, mx: "auto", mb: 2, display: "grid", placeItems: "center", bgcolor: "#17352e", borderRadius: 4, border: "4px solid #31554b", boxShadow: "0 12px 35px rgba(18,48,39,.2)" }}>
            <svg width="48" height="96" viewBox="0 0 20 38" fill="none">
              <circle cx="10" cy="6" r="4" fill="#D34D45" />
              <circle cx="10" cy="19" r="4" fill="#E4A52B" />
              <circle cx="10" cy="32" r="4" fill="#48A66A" />
            </svg>
          </Box>
          <Box component="span" sx={{ color: "#17352e", fontWeight: 750, fontSize: "1.25rem", letterSpacing: "-.025em" }}>Régulation du trafic</Box>
        </Box>
      </Box>
      <Container maxWidth="xl" sx={{ py: { xs: 2, md: 3 }, px: { xs: 2, sm: 3 } }}>
        <ErrorBoundary><Routes>
          <Route path="/" element={<LiveDashboardPage />} />
          <Route path="/analysis" element={<AnalysisPage />} />
          <Route path="/analysis/:id" element={<AnalysisPage />} />
          <Route path="/history" element={<HistoryPage />} />
          <Route path="/comparison" element={<ComparisonPage />} />
          <Route path="/campaigns" element={<CampaignsPage />} />
          <Route path="/activity" element={<ActivityPage />} />
          <Route path="/admin" element={analyst.role === "ADMIN" ? <AdminPage /> : <Navigate to="/" replace />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes></ErrorBoundary>
      </Container>
    </Box>
  );
}
