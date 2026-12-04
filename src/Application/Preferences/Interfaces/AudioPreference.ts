import type { PlaybackQuality } from "@/Application/Audio/Interfaces/PlaybackQuality";
import type { RenderAheadMode } from "@/Application/Audio/Types/RenderAheadMode";

export interface AudioPreference
{
  readonly bufferFrames: number;
  readonly deviceId: string | null;
  readonly playbackQuality?: PlaybackQuality;
  readonly bufferBeforeLight?: number;
  readonly renderAhead?: RenderAheadMode;
}
