import type { TokenUsage } from "@/Views/Components/Vendor/AssistantUi/context-display.aui";

export interface ChatContextUsageProps
{
  readonly usage: TokenUsage;
  readonly contextWindow: number;
  readonly className?: string;
}
