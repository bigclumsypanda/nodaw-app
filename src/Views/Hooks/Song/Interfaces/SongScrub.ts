import type { SongScrubHandlers } from "@/Views/Models/Song/Interfaces/SongScrubHandlers";

export interface SongScrub
{
  readonly frameFor: (position: number) => number;
  readonly scrubbing: boolean;
  readonly handlers: SongScrubHandlers;
}
