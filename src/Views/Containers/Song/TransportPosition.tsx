import { usePlaybackPosition } from "@/Views/Hooks/Song/usePlaybackPosition";
import type { TransportPositionProps } from "@/Views/Models/Song/Interfaces/TransportPositionProps";
import { SongPositionFormat } from "@/Views/Models/Song/Models/SongPositionFormat";

export function TransportPosition({ telemetry }: TransportPositionProps)
{
  const position = usePlaybackPosition(telemetry);

  return (
    <div className="flex h-8 shrink-0 items-center rounded-lg bg-muted px-3 font-mono text-base font-medium tracking-tight tabular-nums" data-testid="transport-position">
      {SongPositionFormat.format(position)}
    </div>
  );
}
