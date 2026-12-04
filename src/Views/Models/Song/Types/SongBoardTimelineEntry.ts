import type { PerformedMarker } from "@/Domain/Music/Expansion/Types/PerformedTypes";

export interface SongBoardTimelineEntry
{
  readonly marker: PerformedMarker;
  readonly startTick: number;
  readonly endTick: number;
}
