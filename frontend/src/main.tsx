import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { CssBaseline, ThemeProvider, createTheme } from "@mui/material";
import { BrowserRouter } from "react-router-dom";
import App from "./App";

const theme = createTheme({
  palette: {
    mode: "light",
    primary: { main: "#26734d", dark: "#18583a", light: "#e8f3eb" },
    secondary: { main: "#b87918", dark: "#8e5b0d", light: "#fff4d9" },
    success: { main: "#26734d", dark: "#18583a", light: "#e8f3eb" },
    warning: { main: "#a7660b", dark: "#804c06", light: "#fff3d8" },
    error: { main: "#b42318", dark: "#8c1d16", light: "#fdecea" },
    info: { main: "#176b82", dark: "#125568", light: "#e8f4f7" },
  },
  typography: {
    fontFamily: 'Inter, "Segoe UI", Arial, sans-serif',
    h5: { fontSize: "1.45rem" },
    h6: { fontSize: "1.05rem" },
  },
  shape: { borderRadius: 10 },
  components: {
    MuiButton: { styleOverrides: { root: { textTransform: "none", fontWeight: 650, borderRadius: 9 } } },
    MuiCard: { styleOverrides: { root: { border: "1px solid #d9e4dc", boxShadow: "0 2px 9px rgba(27, 55, 43, .035)" } } },
    MuiTab: { styleOverrides: { root: { minHeight: 48, fontWeight: 650, textTransform: "none", "&.Mui-selected": { color: "#18583a" } } } },
    MuiTooltip: { styleOverrides: { tooltip: { maxWidth: 280, fontSize: "0.78rem", lineHeight: 1.5, padding: "9px 12px" } } },
    MuiTableCell: { styleOverrides: { root: { fontVariantNumeric: "tabular-nums" } } },
    MuiCssBaseline: { styleOverrides: { body: { fontVariantNumeric: "tabular-nums" }, "*:focus-visible": { outline: "3px solid #0b7285", outlineOffset: 2 }, "@media (prefers-reduced-motion: reduce)": { "*, *::before, *::after": { scrollBehavior: "auto !important", animationDuration: "0.01ms !important", animationIterationCount: "1 !important", transitionDuration: "0.01ms !important" } } } },
  },
});

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </ThemeProvider>
  </StrictMode>,
);
