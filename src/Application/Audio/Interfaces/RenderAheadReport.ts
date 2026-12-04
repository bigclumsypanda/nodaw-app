import type { RenderAheadTrack } from "./RenderAheadTrack";

export interface RenderAheadReport
{
  readonly tracks: readonly RenderAheadTrack[];
  readonly prepared: readonly string[];
}
