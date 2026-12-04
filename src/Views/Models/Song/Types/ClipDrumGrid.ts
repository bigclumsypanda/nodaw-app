import type { ClipKind } from "@/Domain/Music/Score/Types/ScoreAst";

import type { ClipDrumBar } from "./ClipDrumBar";
import type { ClipSelection } from "./ClipSelection";

export interface ClipDrumGrid
{
  readonly address: ClipSelection;
  readonly supported: boolean;
  readonly kind: ClipKind | null;
  readonly pattern: string | null;
  readonly lanes: readonly string[];
  readonly stepsPerBar: number;
  readonly bars: readonly ClipDrumBar[];
  readonly error: string | null;
}
