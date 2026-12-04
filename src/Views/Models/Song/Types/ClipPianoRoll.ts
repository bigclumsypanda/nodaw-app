import type { ClipKind } from "@/Domain/Music/Score/Types/ScoreAst";

import type { ClipChordBar } from "./ClipChordBar";
import type { ClipControl } from "./ClipControl";
import type { ClipNote } from "./ClipNote";
import type { ClipSelection } from "./ClipSelection";

export interface ClipPianoRoll
{
  readonly address: ClipSelection;
  readonly hasClip: boolean;
  readonly kind: ClipKind | null;
  readonly generator: boolean;
  readonly frozen: boolean;
  readonly clipArticulation: string | null;
  readonly notes: readonly ClipNote[];
  readonly controls: readonly ClipControl[];
  readonly chords: readonly ClipChordBar[];
  readonly bars: number;
  readonly barTicks: number;
  readonly stepTicks: number;
  readonly startTick: number;
  readonly endTick: number;
  readonly lowMidi: number;
  readonly highMidi: number;
  readonly tonicPc: number;
  readonly scalePcs: readonly number[];
  readonly keyLabel: string;
  readonly error: string | null;
}
