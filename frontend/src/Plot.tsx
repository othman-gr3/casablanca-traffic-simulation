import { Suspense, lazy, useCallback, useMemo, useRef, useState } from "react";
import { Box, Typography } from "@mui/material";
import type { PlotParams } from "react-plotly.js/factory";

const LazyPlot = lazy(async () => {
  const [{ default: createPlotlyComponent }, { default: Plotly }] = await Promise.all([
    import("react-plotly.js/factory"),
    import("plotly.js-basic-dist-min"),
  ]);
  return { default: createPlotlyComponent(Plotly) };
});

type HoverPoint = {
  x?: unknown;
  y?: unknown;
  text?: unknown;
  customdata?: unknown;
  pointNumber?: number;
  fullData?: {
    name?: string;
    hovertemplate?: string;
    customdata?: unknown[];
    error_y?: { array?: unknown[] };
  };
};

function hoverLines(point: HoverPoint): string[] {
  const template = point.fullData?.hovertemplate;
  if (!template) return [point.fullData?.name ?? "Donnée", `X : ${String(point.x ?? "—")}`, `Y : ${String(point.y ?? "—")}`];
  const index = point.pointNumber ?? 0;
  const values: Record<string, unknown> = {
    x: point.x,
    y: point.y,
    text: point.text,
    customdata: point.customdata ?? point.fullData?.customdata?.[index],
    "fullData.name": point.fullData?.name,
    "error_y.array": point.fullData?.error_y?.array?.[index],
  };
  return template.split("<extra>")[0]
    .replace(/%\{([\w.]+)(?::\.(\d+)f)?\}/g, (_match, field: string, decimals: string | undefined) => {
      const value = values[field];
      if (value == null) return "—";
      return decimals !== undefined && Number.isFinite(Number(value))
        ? Number(value).toFixed(Number(decimals)) : String(value);
    })
    .replace(/<\/?b>/gi, "")
    .split(/<br\s*\/?\s*>/i)
    .map((line) => line.trim())
    .filter(Boolean);
}

export default function Plot(props: PlotParams) {
  const section = useRef<HTMLElement | null>(null);
  const pointer = useRef({ x: 0, y: 0 });
  const [hover, setHover] = useState<{ lines: string[]; left: number; top: number } | null>(null);
  const layoutTitle = (props.layout as { title?: string | { text?: string } } | undefined)?.title;
  const plotTitle = typeof layoutTitle === "string"
    ? layoutTitle
    : layoutTitle?.text ?? "Graphique des données de simulation";
  const layout = useMemo(() => {
    const baseLayout = (props.layout && typeof props.layout === "object")
      ? props.layout as Record<string, unknown> : {};
    const baseHoverLabel = (baseLayout.hoverlabel && typeof baseLayout.hoverlabel === "object")
      ? baseLayout.hoverlabel as Record<string, unknown> : {};
    return {
      ...baseLayout,
      hovermode: "closest" as const,
      hoverdistance: 80,
      hoverlabel: {
        bgcolor: "#ffffff",
        bordercolor: "#334155",
        font: { color: "#17212b", size: 13 },
        ...baseHoverLabel,
      },
    };
  }, [props.layout]);

  const onHover = useCallback<NonNullable<PlotParams["onHover"]>>((event) => {
    props.onHover?.(event);
    const point = (event.points?.[0] ?? null) as HoverPoint | null;
    const bounds = section.current?.getBoundingClientRect();
    if (!point || !bounds) return;
    const mouse = event.event as MouseEvent | undefined;
    const x = (mouse?.clientX ?? pointer.current.x) - bounds.left;
    const y = (mouse?.clientY ?? pointer.current.y) - bounds.top;
    setHover({
      lines: hoverLines(point),
      left: Math.max(8, Math.min(x + 12, bounds.width - 248)),
      top: Math.max(8, Math.min(y + 12, bounds.height - 112)),
    });
  }, [props.onHover]);

  const onUnhover = useCallback<NonNullable<PlotParams["onUnhover"]>>((event) => {
    props.onUnhover?.(event);
    setHover(null);
  }, [props.onUnhover]);

  return (
    <Box component="section" role="region" aria-label={plotTitle} ref={section}
      onMouseMove={(event) => { pointer.current = { x: event.clientX, y: event.clientY }; }}
      onMouseLeave={() => setHover(null)}
      sx={{ minWidth: 0, position: "relative", "& .hoverlayer .hovertext": { visibility: "hidden" } }}>
      <Suspense fallback={<Typography role="status" color="text.secondary">Chargement du graphique…</Typography>}>
        <LazyPlot {...props} layout={layout} onHover={onHover} onUnhover={onUnhover} />
      </Suspense>
      {hover && <Box role="tooltip" sx={{ position: "absolute", left: hover.left, top: hover.top,
        zIndex: 10, pointerEvents: "none", maxWidth: "min(240px, calc(100% - 16px))",
        px: 1.25, py: 0.75, bgcolor: "#fff", color: "#17212b", border: "1px solid #334155",
        boxShadow: "0 2px 8px rgba(0,0,0,.12)", borderRadius: 0.5,
        fontSize: 12.5, lineHeight: 1.4, fontVariantNumeric: "tabular-nums" }}>
        {hover.lines.map((line, index) => <Box key={`${index}-${line}`}>{line}</Box>)}
      </Box>}
    </Box>
  );
}
