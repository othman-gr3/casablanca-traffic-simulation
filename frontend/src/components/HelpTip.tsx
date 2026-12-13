import { IconButton, Tooltip } from "@mui/material";

interface HelpTipProps {
  text: string;
  label?: string;
}

export default function HelpTip({ text, label = "Afficher l’aide" }: HelpTipProps) {
  return (
    <Tooltip title={text} arrow enterTouchDelay={0}>
      <IconButton
        size="small"
        aria-label={`${label} : ${text}`}
        sx={{
          width: 26,
          height: 26,
          color: "text.secondary",
          border: "1px solid",
          borderColor: "divider",
          "&:hover": { color: "primary.dark", bgcolor: "success.light" },
        }}
      >
        <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none">
          <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="1.8" />
          <path d="M12 11v5m0-8h.01" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        </svg>
      </IconButton>
    </Tooltip>
  );
}
