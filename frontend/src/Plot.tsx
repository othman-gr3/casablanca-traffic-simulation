import { Suspense, lazy } from "react";
import { Box, Typography } from "@mui/material";
import type { PlotParams } from "react-plotly.js/factory";

const LazyPlot = lazy(async () => {
  const [{ default: createPlotlyComponent }, { default: Plotly }] = await Promise.all([
    import("react-plotly.js/factory"),
    import("plotly.js-basic-dist-min"),
  ]);
  return { default: createPlotlyComponent(Plotly) };
});

export default function Plot(props: PlotParams) {
  const layoutTitle = (props.layout as { title?: string | { text?: string } } | undefined)?.title;
  const plotTitle = typeof layoutTitle === "string"
    ? layoutTitle
    : layoutTitle?.text ?? "Graphique des données de simulation";
  return (
    <Box component="section" role="region" aria-label={plotTitle} sx={{ minWidth: 0 }}>
      <Suspense fallback={<Typography role="status" color="text.secondary">Chargement du graphique…</Typography>}>
        <LazyPlot {...props} />
      </Suspense>
    </Box>
  );
}
