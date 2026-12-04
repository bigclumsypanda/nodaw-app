import type { AutoMixReport } from "@/Application/Audio/Interfaces/AutoMixReport";
import type { PreparedTrackLookup } from "@/Application/Audio/Interfaces/PreparedTrackLookup";
import type { TakeClipPreparer } from "@/Application/Audio/Interfaces/TakeClipPreparer";
import { MixedCompilation } from "@/Application/Audio/Models/MixedCompilation";
import { RenderPlanCompiler } from "@/Application/Audio/Models/RenderPlanCompiler";
import type { StemMeasurementStore } from "@/Application/Audio/Models/StemMeasurementStore";
import { TempoMapBuilder } from "@/Application/Audio/Models/TempoMapBuilder";
import type { ContentLookup } from "@/Application/Content/Interfaces/ContentLookup";
import { ContentCatalog } from "@/Application/Content/Models/ContentCatalog";
import type { PluginCatalog } from "@/Application/Plugins/Models/PluginCatalog";
import { PluginSourcesBuilder } from "@/Application/Plugins/Models/PluginSourcesBuilder";
import type { ProjectStamp } from "@/Application/Projects/ProjectFiles/Interfaces/ProjectStamp";
import { ProjectStampGuard } from "@/Application/Projects/ProjectFiles/Models/ProjectStampGuard";
import { ExpansionEngine } from "@/Domain/Music/Expansion/Models/ExpansionEngine";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";

import { MUSIC_TOOL_SONG_CHANGED } from "../Config/ExportToolConfig";
import type { MusicToolCompilation } from "../Interfaces/MusicToolCompilation";
import type { MusicToolSetDependencies } from "../Interfaces/MusicToolSetDependencies";

export class MusicToolCompiler
{
  private readonly projectFiles: MusicToolSetDependencies["projectFiles"];
  private readonly content: (() => ContentLookup) | undefined;
  readonly stems: StemMeasurementStore | undefined;
  private readonly plugins: PluginCatalog | null;
  readonly takes: TakeClipPreparer | null;
  private readonly prepared: PreparedTrackLookup | null;

  constructor(dependencies: Pick<MusicToolSetDependencies, "projectFiles" | "content" | "stems" | "plugins" | "takeClips" | "preparedTracks">)
  {
    this.projectFiles = dependencies.projectFiles;
    this.content = dependencies.content;
    this.stems = dependencies.stems;
    this.plugins = dependencies.plugins?.catalog ?? null;
    this.takes = dependencies.takeClips ?? null;
    this.prepared = dependencies.preparedTracks ?? null;
  }

  compile(scoreText: string): MusicToolCompilation
  {
    const score = ScoreParser.parse({ text: scoreText });
    const performed = ExpansionEngine.expand(score);

    const compilation = RenderPlanCompiler.compile({
      score,
      performed,
      dependencies: this.projectFiles.current()?.dependencies ?? [],
      content: this.content?.() ?? ContentCatalog.EMPTY,
      sounds: this.projectFiles.assets.soundTexts(),
      projectSamples: this.projectFiles.assets.registeredSamples(),
      stems: this.stems ?? null,
      plugins: PluginSourcesBuilder.of(this.projectFiles.current(), this.projectFiles.currentSong(), this.plugins),
      takes: this.takes,
      prepared: this.prepared,
    });

    const tempo = TempoMapBuilder.build(score, performed);

    return { ok: true, score, performed, plan: compilation.plan, framesAt: tempo.framesAt, automix: compilation.automix, takes: compilation.takes, renderAhead: compilation.renderAhead };
  }

  stamp(): ProjectStamp
  {
    return ProjectStampGuard.stamp(this.projectFiles);
  }

  isCurrent(stamp: ProjectStamp): boolean
  {
    return ProjectStampGuard.isCurrent(this.projectFiles, stamp);
  }

  stopped(stamp: ProjectStamp, signal: AbortSignal | undefined, cancelled: string): string | null
  {
    if (signal?.aborted === true) {
      return cancelled;
    }

    return this.isCurrent(stamp) ? null : MUSIC_TOOL_SONG_CHANGED;
  }

  async mixed(scoreText: string, signal?: AbortSignal, stamp: ProjectStamp = this.stamp()): Promise<MusicToolCompilation>
  {
    const compilation = await MixedCompilation.settle(() => this.compile(scoreText), (compiled) => (compiled.ok ? compiled : null), {
      stems: this.stems ?? null,
      takes: this.takes,
      prepared: this.prepared,
      ...(signal === undefined ? {} : { signal }),
    });

    if (!this.isCurrent(stamp)) {
      return { ok: false, error: MUSIC_TOOL_SONG_CHANGED };
    }

    return compilation;
  }

  forgetMissingPrepared(error: unknown): boolean
  {
    return this.prepared?.forgetMissing?.(error instanceof Error ? error.message : String(error)) ?? false;
  }

  automix(scoreText: string): AutoMixReport | null
  {
    try {
      const compilation = this.compile(scoreText);

      return compilation.ok ? compilation.automix : null;
    } catch {
      return null;
    }
  }

  warnings(scoreText: string): readonly string[]
  {
    try {
      const score = ScoreParser.parse({ text: scoreText });

      if (score.diagnostics.length > 0) {
        return [];
      }

      const performed = ExpansionEngine.expand(score);

      const compilation = RenderPlanCompiler.compile({
        score,
        performed,
        dependencies: [],
        content: this.content?.() ?? ContentCatalog.EMPTY,
        sounds: this.projectFiles.assets.soundTexts(),
        projectSamples: this.projectFiles.assets.registeredSamples(),
        plugins: PluginSourcesBuilder.of(this.projectFiles.current(), this.projectFiles.currentSong(), this.plugins),
        takes: this.takes,
      });

      return compilation.warnings.map((warning) => warning.message);
    } catch {
      return [];
    }
  }
}
