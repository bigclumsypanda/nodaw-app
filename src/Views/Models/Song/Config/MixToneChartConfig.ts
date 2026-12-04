import type { ChartConfig } from "@/Views/Components/Ui/chart";

export const MIX_TONE_CHART_CONFIG = {
  band: { label: "Target", color: "var(--chart-2)" },
  measured: { label: "Mix", color: "var(--chart-1)" },
} satisfies ChartConfig;
