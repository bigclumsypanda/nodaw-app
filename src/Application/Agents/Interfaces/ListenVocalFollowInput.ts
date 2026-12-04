import type { AutoMixDecision } from "@/Application/Audio/Interfaces/AutoMixDecision";
import type { TakeClipSources } from "@/Application/Audio/Interfaces/TakeClipSources";
import type { RenderPlan } from "@/Application/Audio/Types/RenderPlan";
import type { PerformedScore } from "@/Domain/Music/Expansion/Types/PerformedTypes";
import type { Score } from "@/Domain/Music/Score/Types/ScoreAst";

import type { BackingSection } from "../Types/BackingSection";

export interface ListenVocalFollowInput
{
  readonly score: Score;
  readonly performed: PerformedScore;
  readonly plan: RenderPlan;
  readonly framesAt: (tick: number) => number;
  readonly takes: TakeClipSources | null;
  readonly mix: readonly AutoMixDecision[];
  readonly backing?: ReadonlyMap<string, BackingSection> | null;
}
