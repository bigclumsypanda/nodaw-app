import type { PerformedScore } from "@/Domain/Music/Expansion/Types/PerformedTypes";
import type { Score } from "@/Domain/Music/Score/Types/ScoreAst";
import type { ProjectPluginLock } from "@/Domain/Project/Types/ProjectPluginLock";

import type { PluginCompileSources } from "./PluginCompileSources";
import type { RenderPlanWarning } from "./RenderPlanWarning";

export interface PluginTrackInput
{
  readonly score: Score;
  readonly performed: PerformedScore;
  readonly track: string;
  readonly sound: string;
  readonly sources: PluginCompileSources;
  readonly warnings: RenderPlanWarning[];
  readonly locks: Map<string, ProjectPluginLock>;
  readonly fingerprints: Map<string, string>;
}
