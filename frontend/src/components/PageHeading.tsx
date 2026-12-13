import { Box, Stack, Typography } from "@mui/material";
import HelpTip from "./HelpTip";

interface PageHeadingProps {
  title: string;
  description: string;
  help: string;
}

export default function PageHeading({ title, description, help }: PageHeadingProps) {
  return (
    <Stack direction="row" spacing={1.5} alignItems="center" sx={{ mb: 1 }}>
      <Box aria-hidden="true" sx={{ width: 5, alignSelf: "stretch", minHeight: 46, borderRadius: 4, bgcolor: "primary.main" }} />
      <Box sx={{ flex: 1 }}>
        <Stack direction="row" alignItems="center" spacing={0.75}>
          <Typography variant="h5" component="h1" sx={{ fontWeight: 750, letterSpacing: "-.025em" }}>{title}</Typography>
          <HelpTip label={`À propos de ${title}`} text={help} />
        </Stack>
        <Typography color="text.secondary" variant="body2">{description}</Typography>
      </Box>
    </Stack>
  );
}
