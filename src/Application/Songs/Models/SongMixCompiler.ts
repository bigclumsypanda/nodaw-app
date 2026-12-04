import type { PreparedTrackLookup } from "@/Application/Audio/Interfaces/PreparedTrackLookup";
import type { RenderPlanCompilation } from "@/Application/Audio/Interfaces/RenderPlanCompilation";
import type { TakeClipPreparer } from "@/Application/Audio/Interfaces/TakeClipPreparer";
import { MixedCompilation } from "@/Application/Audio/Models/MixedCompilation";
import { PlaybackRenderAhead } from "@/Application/Audio/Models/PlaybackRenderAhead";
import { RenderPlanCompiler } from "@/Application/Audio/Models/RenderPlanCompiler";
import type { StemMeasurementStore } from "@/Application/Audio/Models/StemMeasurementStore";
import type { RenderPlan } from "@/Application/Audio/Types/RenderPlan";
import type { ContentLookup } from "@/Application/Content/Interfaces/ContentLookup";
import type { PluginCatalog } from "@/Application/Plugins/Models/PluginCatalog";
import { PluginSourcesBuilder } from "@/Application/Plugins/Models/PluginSourcesBuilder";
import type { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import { ExpansionEngine } from "@/Domain/Music/Expansion/Models/ExpansionEngine";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import type { ProjectSong } from "@/Domain/Project/Interfaces/ProjectSong";

export class SongMixCompiler
{
  private readonly projectFiles: ProjectFileService;
  private readonly content: () => ContentLookup;
  private readonly plugins: PluginCatalog | null;
  private readonly stems: StemMeasurementStore | null;
  private readonly takes: TakeClipPreparer | null;
  private readonly prepared: PreparedTrackLookup | null;

  constructor(dependencies: {
    readonly projectFiles: ProjectFileService;
    readonly content: () => ContentLookup;
    readonly plugins: PluginCatalog | null;
    readonly stems: StemMeasurementStore | null;
    readonly takes: TakeClipPreparer | null;
    readonly prepared?: PreparedTrackLookup | null;
  })
  {
    this.projectFiles = dependencies.projectFiles;
    this.content = dependencies.content;
    this.plugins = dependencies.plugins;
    this.stems = dependencies.stems;
    this.takes = dependencies.takes;
    this.prepared = dependencies.prepared ?? null;
  }

  compile(song: ProjectSong, prepared: PreparedTrackLookup | null = null): RenderPlanCompilation
  {
    const score = ScoreParser.parse({ text: song.score });

    return RenderPlanCompiler.compile({
      score,
      performed: ExpansionEngine.expand(score),
      dependencies: this.projectFiles.current()?.dependencies ?? [],
      content: this.content(),
      sounds: this.projectFiles.assets.soundTexts(),
      projectSamples: this.projectFiles.assets.registeredSamples(),
      stems: this.stems,
      plugins: PluginSourcesBuilder.of(this.projectFiles.current(), song, this.plugins),
      takes: this.takes,
      prepared,
    });
  }

  lease(plan: RenderPlan): Promise<() => void>
  {
    return this.prepared?.lease?.(PlaybackRenderAhead.stems(plan)) ?? Promise.resolve(() => undefined);
  }

  mixed(song: ProjectSong, signal?: AbortSignal): Promise<RenderPlanCompilation>
  {
    return MixedCompilation.settle(() => this.compile(song, this.prepared), (compilation) => compilation, {
      stems: this.stems,
      takes: this.takes,
      prepared: this.prepared,
      ...(signal === undefined ? {} : { signal }),
    });
  }
}
