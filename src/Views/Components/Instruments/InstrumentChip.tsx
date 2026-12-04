import { useInstrumentLabels } from "@/Views/Hooks/Instruments/useInstrumentLabels";
import { cn } from "@/Views/Lib/Cn/cn";
import type { InstrumentChipProps } from "@/Views/Models/Instruments/Interfaces/InstrumentChipProps";
import { SongRolePalette } from "@/Views/Models/Song/Models/SongRolePalette";

import { InstrumentIcon } from "./InstrumentIcon";

export function InstrumentChip({ instrument, role, count, className, testId }: InstrumentChipProps)
{
  const labels = useInstrumentLabels();
  const tone = role === undefined ? "text-muted-foreground" : SongRolePalette.tone(role).note;

  return (
    <span
      className={cn("inline-flex h-6 shrink-0 items-center gap-1.5 rounded-full border bg-card px-2 text-xs", className)}
      data-instrument={instrument}
      data-testid={testId}
    >
      <InstrumentIcon className={cn("size-3.5", tone)} instrument={instrument} />
      {labels.instrument(instrument)}
      {count !== undefined && count > 1 && <span className="text-muted-foreground tabular-nums">×{count}</span>}
    </span>
  );
}
