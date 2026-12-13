import { Box } from "@mui/material";
import HelpTip from "./HelpTip";

interface TableHelpHeaderProps {
  label: string;
  explanation: string;
  align?: "left" | "right";
}

export default function TableHelpHeader({ label, explanation, align = "left" }: TableHelpHeaderProps) {
  return (
    <Box sx={{ display: "inline-flex", alignItems: "center", justifyContent: align === "right" ? "flex-end" : "flex-start", gap: 0.5 }}>
      <span>{label}</span>
      <HelpTip label={`Explication : ${label}`} text={explanation} />
    </Box>
  );
}
