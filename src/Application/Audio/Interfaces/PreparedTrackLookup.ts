import type { RenderAheadMode } from "../Types/RenderAheadMode";
import type { RenderAheadTrack } from "./RenderAheadTrack";

export interface PreparedTrackLookup
{
  readonly mode: RenderAheadMode;
  live(track: string): boolean;
  find(key: string): string | null;
  forgetMissing?(message: string): boolean;
  prepareNow?(tracks: readonly RenderAheadTrack[], signal?: AbortSignal): Promise<boolean>;
  waiting?(track: string): boolean;
  lease?(paths: readonly string[]): Promise<() => void>;
}
