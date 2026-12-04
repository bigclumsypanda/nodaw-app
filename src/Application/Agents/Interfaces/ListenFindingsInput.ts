import type { AutoMasterReport } from "@/Application/Audio/Interfaces/AutoMasterReport";
import type { AutoMixDecision } from "@/Application/Audio/Interfaces/AutoMixDecision";
import type { AutoMixMasking } from "@/Application/Audio/Interfaces/AutoMixMasking";
import type { TakeClipSources } from "@/Application/Audio/Interfaces/TakeClipSources";
import type { RenderPlan } from "@/Application/Audio/Types/RenderPlan";
import type { PerformedScore } from "@/Domain/Music/Expansion/Types/PerformedTypes";
import type { Score } from "@/Domain/Music/Score/Types/ScoreAst";

import type { BackingSection } from "../Types/BackingSection";

export interface ListenFindingsInput
{
  readonly plan: RenderPlan;
  readonly score: Score;
  readonly performed: PerformedScore;
  readonly fromFrame: number;
  readonly toFrame: number;
  readonly framesAt: (tick: number) => number;
  readonly metrics: Record<string, unknown> | null;
  readonly dependencyIds: readonly string[];
  readonly loopRequested: boolean;
  readonly harmonyTracks: ReadonlySet<string>;
  readonly residualMasking: readonly AutoMixMasking[];
  readonly master: AutoMasterReport | null;
  readonly takes?: TakeClipSources | null;
  readonly mixTracks?: readonly AutoMixDecision[];
  readonly backing?: ReadonlyMap<string, BackingSection> | null;
  readonly solo?: readonly string[] | null;
}
