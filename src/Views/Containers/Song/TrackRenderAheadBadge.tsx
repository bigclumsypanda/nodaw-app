import { AudioWaveform } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/Views/Components/Ui/tooltip";
import { cn } from "@/Views/Lib/Cn/cn";
import type { TrackRenderAheadBadgeProps } from "@/Views/Models/Song/Interfaces/TrackRenderAheadBadgeProps";
import { useRenderAheadSnapshot } from "@/Views/Providers/RenderAhead/render-ahead-context";

export function TrackRenderAheadBadge({ track }: TrackRenderAheadBadgeProps)
{
  const { t } = useTranslation("home");
  const state = useRenderAheadSnapshot().tracks.get(track);

  if (state === undefined) {
    return null;
  }

  const label = t(`bootstrap.renderAhead.${state}`);

  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          <span aria-label={label} className="flex shrink-0" data-testid={`song-track-render-ahead-${track}`} data-state={state} role="img">
            <AudioWaveform aria-hidden="true" className={cn("size-3.5", state === "prepared" ? "text-primary" : "animate-pulse text-muted-foreground")} />
          </span>
        </TooltipTrigger>
        <TooltipContent>{label}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
