import type { ContentLookup } from "@/Application/Content/Interfaces/ContentLookup";
import type { PerformedScore } from "@/Domain/Music/Expansion/Types/PerformedTypes";
import type { Score } from "@/Domain/Music/Score/Types/ScoreAst";
import type { ProjectDependencyLock } from "@/Domain/Project/Types/ProjectDependencyLock";

import type { PluginCompileSources } from "./PluginCompileSources";
import type { PreparedTrackLookup } from "./PreparedTrackLookup";
import type { StemMeasurementLookup } from "./StemMeasurementLookup";
import type { TakeClipSources } from "./TakeClipSources";

export interface RenderPlanCompileInput
{
  readonly score: Score;
  readonly performed: PerformedScore;
  readonly dependencies: readonly ProjectDependencyLock[];
  readonly content?: ContentLookup;
  readonly sounds?: ReadonlyMap<string, string>;
  readonly projectSamples?: ReadonlySet<string>;
  readonly engineVersion?: string;
  readonly intensity?: number;
  readonly stems?: StemMeasurementLookup | null;
  readonly plugins?: PluginCompileSources | null;
  readonly takes?: TakeClipSources | null;
  readonly prepared?: PreparedTrackLookup | null;
}
