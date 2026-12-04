import type { PlaybackTelemetryStore } from "../Models/PlaybackTelemetryStore";

import type { SongScrubHandlers } from "./SongScrubHandlers";

export interface SongSeekRulerProps
{
  readonly widths: readonly number[];
  readonly bars: readonly number[];
  readonly telemetry: PlaybackTelemetryStore;
  readonly frameFor: (position: number) => number;
  readonly endFrame: number;
  readonly handlers: SongScrubHandlers;
}
