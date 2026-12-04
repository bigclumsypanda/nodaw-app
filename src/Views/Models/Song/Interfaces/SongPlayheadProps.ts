import type { RefObject } from "react";

import type { PlaybackFormPart } from "@/Application/Audio/Interfaces/PlaybackFormPart";

import type { PlaybackTelemetryStore } from "../Models/PlaybackTelemetryStore";

import type { SongScrubHandlers } from "./SongScrubHandlers";

export interface SongPlayheadProps
{
  readonly telemetry: PlaybackTelemetryStore;
  readonly frameFor: (position: number) => number;
  readonly scrubbing: boolean;
  readonly handlers: SongScrubHandlers;
  readonly parts: readonly PlaybackFormPart[];
  readonly widths: readonly number[];
  readonly scroller: RefObject<HTMLElement | null>;
}
