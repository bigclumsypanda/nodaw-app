import type { AutoMixCompressor } from "./AutoMixCompressor";
import type { AutoMixCut } from "./AutoMixCut";
import type { AutoMixDecisionKind } from "./AutoMixDecisionKind";
import type { AutoMixTrackState } from "./AutoMixTrackState";

export interface AutoMixDecision
{
  readonly track: string;
  readonly role: string;
  readonly state: AutoMixTrackState;
  readonly stemLufs: number | null;
  readonly trimDb: number;
  readonly compressor: AutoMixCompressor | null;
  readonly hpfHz: number | null;
  readonly tiltDb: number;
  readonly cuts: readonly AutoMixCut[];
  readonly pan: number | null;
  readonly optedOut: readonly AutoMixDecisionKind[];
}
