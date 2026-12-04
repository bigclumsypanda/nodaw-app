import { CONTEXT_USAGE } from "./Config/ContextUsageConfig";
import type { ContextUsageTone } from "./Types/ContextUsageTone";

export class ContextUsageFormat
{
  static percent(tokens: number, contextWindow: number): number
  {
    if (tokens <= 0 || contextWindow <= 0) {
      return 0;
    }

    return Math.min((tokens / contextWindow) * 100, 100);
  }

  static tokens(count: number): string
  {
    if (count >= 1_000_000) {
      return `${ContextUsageFormat.oneDecimal(count / 1_000_000)}M`;
    }

    if (count >= 1_000) {
      return `${ContextUsageFormat.oneDecimal(count / 1_000)}k`;
    }

    return `${Math.round(count)}`;
  }

  static tone(percent: number): ContextUsageTone
  {
    if (percent > CONTEXT_USAGE.criticalPercent) {
      return "critical";
    }

    return percent >= CONTEXT_USAGE.warningPercent ? "warning" : "normal";
  }

  private static oneDecimal(value: number): string
  {
    return value.toFixed(1).replace(/\.0$/, "");
  }
}
