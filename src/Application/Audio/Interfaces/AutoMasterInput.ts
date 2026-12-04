import type { InsertPlan } from "@/Application/Audio/Types/InsertPlan";
import type { RenderPlan } from "@/Application/Audio/Types/RenderPlan";
import type { ReferenceDef } from "@/Domain/Music/Score/Types/ScoreAst";

import type { NoteActivity } from "./NoteActivity";
import type { PreparedStem } from "./PreparedStem";
import type { StemMeasurementLookup } from "./StemMeasurementLookup";

export interface AutoMasterInput
{
  readonly master: Readonly<Record<string, string>>;
  readonly references: readonly ReferenceDef[];
  readonly plan: RenderPlan;
  readonly activity: ReadonlyMap<string, readonly NoteActivity[]>;
  readonly stems: StemMeasurementLookup | null;
  readonly prepared?: ReadonlyMap<string, PreparedStem>;
  readonly tracksPending: boolean;
  readonly musical: boolean;
  readonly chain?: readonly InsertPlan[];
}
