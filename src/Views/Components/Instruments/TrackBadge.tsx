import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/Views/Components/Ui/tooltip";
import { useInstrumentLabels } from "@/Views/Hooks/Instruments/useInstrumentLabels";
import { cn } from "@/Views/Lib/Cn/cn";
import { TRACK_BADGE_SIZES } from "@/Views/Models/Instruments/Config/TrackBadgeSizes";
import type { TrackBadgeProps } from "@/Views/Models/Instruments/Interfaces/TrackBadgeProps";
import { SongRolePalette } from "@/Views/Models/Song/Models/SongRolePalette";

import { InstrumentIcon } from "./InstrumentIcon";

export function TrackBadge({ instrument, role, detail, size = "sm", className, testId }: TrackBadgeProps)
{
  const labels = useInstrumentLabels();
  const tone = SongRolePalette.tone(role);
  const sizes = TRACK_BADGE_SIZES[size];
  const label = `${labels.role(role)} · ${detail ?? labels.instrument(instrument)}`;

  return (
    <TooltipProvider delayDuration={200}>
      <Tooltip>
        <TooltipTrigger asChild>
          <span
            aria-label={label}
            className={cn("inline-flex shrink-0 items-center justify-center border", tone.block, tone.note, sizes.tile, className)}
            data-instrument={instrument}
            data-testid={testId}
            role="img"
          >
            <InstrumentIcon className={sizes.icon} instrument={instrument} />
          </span>
        </TooltipTrigger>
        <TooltipContent>{label}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
