import { cn } from "@/Views/Lib/Cn/cn";
import type { LevelMeterProps } from "@/Views/Models/Song/Interfaces/LevelMeterProps";
import { LevelMeterScale } from "@/Views/Models/Song/Models/LevelMeterScale";

import { LiveMeterShade } from "./LiveMeterShade";

export function LevelMeter({ telemetry, slot, axis, className, label, testId }: LevelMeterProps)
{
  const vertical = axis === "vertical";
  const zero = LevelMeterScale.zero();
  const mark = (percent: number) => (vertical ? { bottom: `${percent}%` } : { left: `${percent}%` });
  const line = vertical ? "inset-x-0 h-px" : "inset-y-0 w-px";

  return (
    <div
      aria-label={label}
      className={cn("relative shrink-0 overflow-hidden rounded-full", className)}
      data-testid={testId}
      role={label === undefined ? undefined : "img"}
      style={{ backgroundImage: LevelMeterScale.gradient(axis) }}
    >
      <LiveMeterShade axis={axis} slot={slot} telemetry={telemetry} />
      <span aria-hidden="true" className={cn("absolute bg-destructive/15", vertical ? "inset-x-0 top-0" : "inset-y-0 right-0")} style={vertical ? { bottom: `${zero}%` } : { left: `${zero}%` }} />
      {LevelMeterScale.ticks().map((percent) => <span key={percent} aria-hidden="true" className={cn("absolute bg-background/60", line)} style={mark(percent)} />)}
      <span aria-hidden="true" className={cn("absolute bg-foreground/55", line)} style={mark(zero)} />
    </div>
  );
}
