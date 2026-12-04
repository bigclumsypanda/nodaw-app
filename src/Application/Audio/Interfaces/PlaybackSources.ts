import type { PluginCompileSources } from "@/Application/Audio/Interfaces/PluginCompileSources";
import type { TakeClipPreparer } from "@/Application/Audio/Interfaces/TakeClipPreparer";
import type { StemMeasurementStore } from "@/Application/Audio/Models/StemMeasurementStore";
import type { ContentLookup } from "@/Application/Content/Interfaces/ContentLookup";
import type { RenderAheadPort } from "@/Application/Ports/Interfaces/RenderAheadPort";
import type { ProjectDependencyLock } from "@/Domain/Project/Types/ProjectDependencyLock";

export interface PlaybackSources
{
  readonly dependencies?: () => readonly ProjectDependencyLock[];
  readonly content?: () => ContentLookup;
  readonly sounds?: () => ReadonlyMap<string, string>;
  readonly samples?: () => ReadonlySet<string>;
  readonly stems?: StemMeasurementStore | null;
  readonly plugins?: () => PluginCompileSources;
  readonly takes?: TakeClipPreparer | null;
  readonly renderAhead?: RenderAheadPort | null;
  readonly project?: () => string | null;
}
