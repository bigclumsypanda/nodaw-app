import { useMemo } from "react";

import { TrackInstrument } from "@/Application/Instruments/Models/TrackInstrument";
import { cn } from "@/Views/Lib/Cn/cn";
import type { TrackLineupProps } from "@/Views/Models/Instruments/Interfaces/TrackLineupProps";

import { TrackBadge } from "./TrackBadge";

export function TrackLineup({ tracks, max = tracks.length, size = "xs", className, testId }: TrackLineupProps)
{
  const shown = useMemo(() => tracks.slice(0, max).map((track) => ({ track, instrument: TrackInstrument.of(track) })), [max, tracks]);
  const more = tracks.length - shown.length;

  return (
    <div className={cn("flex min-w-0 items-center gap-0.5", className)} data-testid={testId}>
      {shown.map(({ track, instrument }, at) => <TrackBadge key={`${track.name ?? ""}-${at}`} detail={track.name} instrument={instrument} role={track.role} size={size} />)}
      {more > 0 && <span className="pl-1 text-[11px] text-muted-foreground tabular-nums">+{more}</span>}
    </div>
  );
}
