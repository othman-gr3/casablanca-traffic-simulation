import { Box, Typography } from "@mui/material";

export default function TrafficLogo() {
  return (
    <Box sx={{ display: "flex", alignItems: "center", gap: 1.25, minWidth: "max-content" }}>
      <Box
        aria-hidden="true"
        sx={{
          width: 34,
          height: 48,
          display: "grid",
          placeItems: "center",
          bgcolor: "#17352e",
          borderRadius: 2,
          border: "2px solid #31554b",
          boxShadow: "0 2px 5px rgba(18, 48, 39, .18)",
          animation: "trafficLogoEnter 340ms cubic-bezier(.2,.8,.2,1) both",
          "@keyframes trafficLogoEnter": {
            "0%": { opacity: 0, transform: "translateY(3px) scale(.92)" },
            "100%": { opacity: 1, transform: "translateY(0) scale(1)" },
          },
          "& .traffic-logo-light": {
            transformBox: "fill-box",
            transformOrigin: "center",
            animation: "trafficLightPulse 520ms ease-out both",
          },
          "& .traffic-logo-red": { animationDelay: "0ms" },
          "& .traffic-logo-amber": { animationDelay: "100ms" },
          "& .traffic-logo-green": { animationDelay: "200ms" },
          "@keyframes trafficLightPulse": {
            "0%": { opacity: 0.55, transform: "scale(.82)" },
            "45%": { opacity: 1, transform: "scale(1.2)" },
            "100%": { opacity: 1, transform: "scale(1)" },
          },
        }}
      >
        <svg width="20" height="38" viewBox="0 0 20 38" fill="none">
          <circle className="traffic-logo-light traffic-logo-red" cx="10" cy="6" r="4" fill="#D34D45" />
          <circle className="traffic-logo-light traffic-logo-amber" cx="10" cy="19" r="4" fill="#E4A52B" />
          <circle className="traffic-logo-light traffic-logo-green" cx="10" cy="32" r="4" fill="#48A66A" />
        </svg>
      </Box>
      <Box>
        <Typography variant="h6" component="div" sx={{ fontWeight: 750, letterSpacing: "-.025em", lineHeight: 1.15 }}>
          Régulation du trafic
        </Typography>
        <Typography variant="caption" color="text.secondary">Simulation SUMO · trafic simulé</Typography>
      </Box>
    </Box>
  );
}
