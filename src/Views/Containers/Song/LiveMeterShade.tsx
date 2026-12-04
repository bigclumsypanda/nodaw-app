import { usePlaybackMeter } from "@/Views/Hooks/Song/usePlaybackMeter";
import type { LiveMeterShadeProps } from "@/Views/Models/Song/Interfaces/LiveMeterShadeProps";

export function LiveMeterShade({ telemetry, slot, axis }: LiveMeterShadeProps)
{
  const percent = usePlaybackMeter(telemetry, slot);
  const transform = axis === "vertical" ? `translateY(${-percent}%)` : `translateX(${percent}%)`;

  return <div className="absolute inset-0 bg-muted will-change-transform" style={{ transform }} />;
}
