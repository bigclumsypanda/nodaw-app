import type { RenderPlan } from "@/Application/Audio/Types/RenderPlan";
import type { PerformedScore } from "@/Domain/Music/Expansion/Types/PerformedTypes";

import type { AutoMixTrackContext } from "./AutoMixTrackContext";
import type { NoteActivity } from "./NoteActivity";
import type { PreparedStem } from "./PreparedStem";
import type { StemMeasurementLookup } from "./StemMeasurementLookup";

export interface AutoMixInput
{
  readonly master: Readonly<Record<string, string>>;
  readonly plan: RenderPlan;
  readonly activity: ReadonlyMap<string, readonly NoteActivity[]>;
  readonly performed: PerformedScore;
  readonly contexts: ReadonlyMap<string, AutoMixTrackContext>;
  readonly stems: StemMeasurementLookup | null;
  readonly prepared?: ReadonlyMap<string, PreparedStem>;
}
