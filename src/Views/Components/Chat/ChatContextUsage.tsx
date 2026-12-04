import { useTranslation } from "react-i18next";

import { ContextDisplay } from "@/Views/Components/Vendor/AssistantUi/context-display.aui";
import { cn } from "@/Views/Lib/Cn/cn";
import { ContextUsageFormat } from "@/Views/Models/Chat/ContextUsageFormat";
import type { ChatContextUsageProps } from "@/Views/Models/Chat/Interfaces/ChatContextUsageProps";
import type { ContextUsageTone } from "@/Views/Models/Chat/Types/ContextUsageTone";

import { ContextUsageRing } from "./ContextUsageRing";

const TEXT_TONES = {
  normal: "text-muted-foreground",
  warning: "text-warning",
  critical: "text-destructive",
} satisfies Record<ContextUsageTone, string>;

export function ChatContextUsage({ usage, contextWindow, className }: ChatContextUsageProps)
{
  const { t } = useTranslation("editor");
  const used = Math.min(usage.totalTokens ?? 0, contextWindow);
  const percent = ContextUsageFormat.percent(used, contextWindow);
  const tone = ContextUsageFormat.tone(percent);
  const percentLabel = `${Math.round(percent)}%`;
  const tokensLabel = `${ContextUsageFormat.tokens(used)} / ${ContextUsageFormat.tokens(contextWindow)}`;

  return (
    <ContextDisplay.Root modelContextWindow={contextWindow} usage={usage}>
      <ContextDisplay.Trigger
        aria-label={t("chat.contextUsage", { tokens: tokensLabel, percent: percentLabel })}
        className={cn("h-8 gap-1.5 px-1.5 text-xs hover:bg-accent", TEXT_TONES[tone], className)}
        data-testid="chat-context-usage"
      >
        <ContextUsageRing percent={percent} tone={tone} />
        <span className="hidden font-mono tabular-nums @lg/composer:inline" data-testid="chat-context-tokens">{tokensLabel}</span>
        <span className="font-mono tabular-nums @lg/composer:hidden" data-testid="chat-context-percent">{percentLabel}</span>
      </ContextDisplay.Trigger>
      <ContextDisplay.Content side="top" />
    </ContextDisplay.Root>
  );
}
