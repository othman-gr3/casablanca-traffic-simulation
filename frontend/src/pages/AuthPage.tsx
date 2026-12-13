import { useState, type FormEvent } from "react";
import { Alert, Box, Button, Card, CardContent, Stack, TextField, ToggleButton, ToggleButtonGroup, Typography } from "@mui/material";
import TrafficLogo from "../components/TrafficLogo";
import { trafficApi, type AuthResponse } from "../api";

interface AuthPageProps {
  onAuthenticated: (response: AuthResponse) => void;
}

export default function AuthPage({ onAuthenticated }: AuthPageProps) {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError("");
    if (mode === "register" && password.length < 10) {
      setError("Le mot de passe doit contenir au moins 10 caractères.");
      return;
    }
    setBusy(true);
    try {
      const response = mode === "register"
        ? await trafficApi.register({ displayName, email, password })
        : await trafficApi.login({ email, password });
      onAuthenticated(response.data);
    } catch (err) {
      const data = (err as { response?: { data?: { message?: string; detail?: string; error?: string } } }).response?.data;
      setError(data?.error ?? data?.detail ?? data?.message ?? "Connexion impossible. Vérifiez vos informations puis réessayez.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Box sx={{ minHeight: "calc(100vh - 140px)", display: "grid", placeItems: "center", py: 4 }}>
      <Card sx={{ width: "min(100%, 460px)" }}>
        <CardContent sx={{ p: { xs: 3, sm: 4 } }}>
          <Stack alignItems="center" spacing={2} sx={{ mb: 3 }}>
            <TrafficLogo />
            <Typography variant="h5" component="h1" textAlign="center">Espace Analyste</Typography>
            <Typography variant="body2" color="text.secondary" textAlign="center">Connectez-vous pour retrouver vos simulations et analyses personnelles.</Typography>
          </Stack>
          <ToggleButtonGroup fullWidth exclusive value={mode} onChange={(_, value: "login" | "register" | null) => { if (value) { setMode(value); setError(""); } }} sx={{ mb: 2 }}>
            <ToggleButton value="login">Connexion</ToggleButton>
            <ToggleButton value="register">Créer un compte</ToggleButton>
          </ToggleButtonGroup>
          <Box component="form" onSubmit={submit}>
            <Stack spacing={2}>
              {mode === "register" && <TextField label="Nom de l’analyste" autoComplete="name" value={displayName} onChange={(e) => setDisplayName(e.target.value)} required inputProps={{ maxLength: 80 }} />}
              <TextField label="Adresse e-mail" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required inputProps={{ maxLength: 254 }} />
              <TextField label="Mot de passe" type="password" autoComplete={mode === "register" ? "new-password" : "current-password"} value={password} onChange={(e) => setPassword(e.target.value)} required inputProps={{ minLength: mode === "register" ? 10 : undefined, maxLength: 128 }} helperText={mode === "register" ? "10 caractères minimum." : undefined} />
              {error && <Alert severity="error">{error}</Alert>}
              <Button type="submit" variant="contained" size="large" disabled={busy}>{busy ? "Veuillez patienter…" : mode === "register" ? "Créer mon compte" : "Se connecter"}</Button>
            </Stack>
          </Box>
        </CardContent>
      </Card>
    </Box>
  );
}
