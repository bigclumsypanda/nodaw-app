import type { RefObject } from "react";

import type { PlaybackFormPart } from "@/Application/Audio/Interfaces/PlaybackFormPart";
import type { PlaybackTelemetryStore } from "@/Views/Models/Song/Models/PlaybackTelemetryStore";

export interface SongScrubInput
{
  readonly contentRef: RefObject<HTMLDivElement | null>;
  readonly parts: readonly PlaybackFormPart[];
  readonly widths: readonly number[];
  readonly telemetry: PlaybackTelemetryStore;
  readonly onSeek: (frame: number) => void;
}
