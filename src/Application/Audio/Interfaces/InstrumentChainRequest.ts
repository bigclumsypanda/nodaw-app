import type { MacroDef } from "@/Domain/Music/Score/Types/ScoreAst";

import type { RenderPlanWarning } from "./RenderPlanWarning";
import type { SoundPreset } from "./SoundPreset";

export interface InstrumentChainRequest
{
  readonly track: string;
  readonly requested: string | null;
  readonly preset: SoundPreset | null;
  readonly macros: readonly MacroDef[];
  readonly warnings: RenderPlanWarning[];
  readonly tempo: number;
}
