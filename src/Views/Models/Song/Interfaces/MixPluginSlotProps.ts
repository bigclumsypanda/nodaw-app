import type { FxSlotDef } from "@/Domain/Music/Score/Types/ScoreAst";

export interface MixPluginSlotProps
{
  readonly track: string;
  readonly index: number;
  readonly slot: FxSlotDef;
}
