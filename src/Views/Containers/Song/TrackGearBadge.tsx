import { Speaker } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/Views/Components/Ui/tooltip";
import type { TrackGearBadgeProps } from "@/Views/Models/Song/Interfaces/TrackGearBadgeProps";

export function TrackGearBadge({ track, gear }: TrackGearBadgeProps)
{
  const { t } = useTranslation("home");
  const label = t("bootstrap.boardGear", { gear });

  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          <span aria-label={label} className="flex shrink-0" data-testid={`song-track-gear-${track}`} role="img">
            <Speaker aria-hidden="true" className="size-3.5 text-primary" />
          </span>
        </TooltipTrigger>
        <TooltipContent>{label}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
