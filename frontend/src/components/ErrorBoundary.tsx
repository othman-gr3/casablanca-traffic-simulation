import { Component, type ErrorInfo, type ReactNode } from "react";
import { Alert, Box, Button, Typography } from "@mui/material";

interface Props { children: ReactNode }
interface State { failed: boolean }

export default class ErrorBoundary extends Component<Props, State> {
  state: State = { failed: false };

  static getDerivedStateFromError(): State {
    return { failed: true };
  }

  componentDidCatch(_error: Error, _info: ErrorInfo): void {
    // Keep the UI recoverable without exposing implementation details.
  }

  render() {
    if (this.state.failed) {
      return (
        <Box role="alert" sx={{ p: 3 }}>
          <Alert severity="error" sx={{ mb: 2 }}>Une erreur empêche l’affichage de cette page.</Alert>
          <Typography sx={{ mb: 2 }}>Rechargez la page pour reprendre l’analyse.</Typography>
          <Button variant="outlined" onClick={() => window.location.reload()}>Recharger la page</Button>
        </Box>
      );
    }
    return this.props.children;
  }
}
