import type { FxSlotDef } from "@/Domain/Music/Score/Types/ScoreAst";
import type { ScoreCommand } from "@/Domain/Transactions/Types/ScoreCommand";

import type { SongEffectsFocus } from "../Models/SongEffectsFocus";

export interface SongTrackEffectsProps
{
  readonly track: string;
  readonly effects: readonly FxSlotDef[];
  readonly focus: SongEffectsFocus;
  readonly onEffects: (commands: readonly ScoreCommand[]) => void;
}
