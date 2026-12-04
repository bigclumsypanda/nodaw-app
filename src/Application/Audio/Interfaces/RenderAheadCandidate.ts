import type { RenderAheadTrack } from "./RenderAheadTrack";

export interface RenderAheadCandidate extends RenderAheadTrack
{
  readonly path: string | null;
  readonly waiting: boolean;
}
