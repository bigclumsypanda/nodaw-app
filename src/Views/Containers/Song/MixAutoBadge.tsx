import { useTranslation } from "react-i18next";

import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/Views/Components/Ui/tooltip";
import type { MixAutoBadgeProps } from "@/Views/Models/Song/Interfaces/MixAutoBadgeProps";

export function MixAutoBadge({ decision }: MixAutoBadgeProps)
{
  const { t } = useTranslation("home");
  const trimmed = decision.state === "measured" || (decision.state === "measuring" && decision.trimDb !== 0);
  const label = trimmed ? t("bootstrap.mixAutoBadge", { value: `${decision.trimDb > 0 ? "+" : ""}${decision.trimDb.toFixed(1)}` }) : t(`bootstrap.mixAutoBadgeStates.${decision.state}`);

  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          <span className="shrink-0 rounded bg-primary/10 px-1.5 py-0.5 text-[11px] font-medium text-primary tabular-nums" data-state-auto={decision.state} data-testid={`mix-auto-${decision.track}`}>
            {label}
          </span>
        </TooltipTrigger>
        <TooltipContent>{t(`bootstrap.mixAutoStates.${decision.state}`)}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
