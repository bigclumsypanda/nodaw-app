import type { AutoMixDecisionKind } from "./AutoMixDecisionKind";
import type { SoundMacroTable } from "./SoundMacroTable";

export interface AutoMixTrackContext
{
  readonly role: string;
  readonly mixRole: string;
  readonly instrumentInserts: number;
  readonly fxInserts?: number;
  readonly fxSlots?: ReadonlyMap<number, number>;
  readonly soundMacros?: SoundMacroTable | null;
  readonly offsetDb: number;
  readonly explicitPan: boolean;
  readonly autoOff: boolean;
  readonly optedOut: ReadonlySet<AutoMixDecisionKind>;
  readonly parent: string | null;
}
