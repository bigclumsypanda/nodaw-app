import type { InsertPlan } from "@/Application/Audio/Types/InsertPlan";
import type { MacroDef, Score } from "@/Domain/Music/Score/Types/ScoreAst";

import type { RenderPlanWarning } from "./RenderPlanWarning";

export interface GearChainRequest
{
  readonly score: Score;
  readonly track: string;
  readonly amp: string | null;
  readonly cab: string | null;
  readonly chain: { readonly inserts: InsertPlan[]; readonly makeupDb: number };
  readonly macros: readonly MacroDef[];
  readonly registered: ReadonlySet<string>;
  readonly warnings: RenderPlanWarning[];
}
