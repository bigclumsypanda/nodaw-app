import type { DependencyRef } from "@/Application/Audio/Types/DependencyRef";
import type { ContentLookup } from "@/Application/Content/Interfaces/ContentLookup";
import type { PerformedScore } from "@/Domain/Music/Expansion/Types/PerformedTypes";
import type { ProjectDependencyLock } from "@/Domain/Project/Types/ProjectDependencyLock";
import type { ProjectPluginLock } from "@/Domain/Project/Types/ProjectPluginLock";

import type { PluginCompileSources } from "./PluginCompileSources";
import type { TakeClipNeeds } from "./TakeClipNeeds";
import type { TakeClipSources } from "./TakeClipSources";

export interface TrackPlanSources
{
  readonly content: ContentLookup | null;
  readonly sounds: ReadonlyMap<string, string>;
  readonly samples: ReadonlySet<string>;
  readonly packRefs: Map<string, DependencyRef>;
  readonly duckSource: string | null;
  readonly plugins: PluginCompileSources | null;
  readonly performed: PerformedScore;
  readonly pluginLocks: Map<string, ProjectPluginLock>;
  readonly fingerprints: Map<string, string>;
  readonly locks: readonly ProjectDependencyLock[];
  readonly takes: TakeClipSources | null;
  readonly framesAt: (tick: number) => number;
  readonly takeNeeds: TakeClipNeeds;
}
