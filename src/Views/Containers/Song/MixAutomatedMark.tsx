import { useTranslation } from "react-i18next";

import { Badge } from "@/Views/Components/Ui/badge";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/Views/Components/Ui/tooltip";
import type { MixAutomatedMarkProps } from "@/Views/Models/Song/Interfaces/MixAutomatedMarkProps";

export function MixAutomatedMark({ sections, testId }: MixAutomatedMarkProps)
{
  const { t } = useTranslation("home");

  if (sections.length === 0) {
    return null;
  }

  return (
    <TooltipProvider delayDuration={0}>
      <Tooltip>
        <TooltipTrigger asChild>
          <Badge className="h-5 shrink-0 px-1.5 text-[10px] text-primary" data-testid={testId} variant="outline">
            {t("bootstrap.mixAutomated")}
          </Badge>
        </TooltipTrigger>
        <TooltipContent data-testid={`${testId}-hint`}>{t("bootstrap.mixAutomatedHint", { sections: sections.join(", ") })}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
