import type { BounceTrackRequest } from "@/Application/Ports/Interfaces/RenderAheadPort";

export interface RenderAheadTrack
{
  readonly track: string;
  readonly chain: number;
  readonly weight: number;
  readonly request: BounceTrackRequest;
}
