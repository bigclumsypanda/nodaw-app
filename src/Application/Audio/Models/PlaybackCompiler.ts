import { PLAYBACK_STEM_CHANNEL } from "@/Application/Audio/Config/AutoMixConfig";
import type { AutoMixReport } from "@/Application/Audio/Interfaces/AutoMixReport";
import type { PluginCompileSources } from "@/Application/Audio/Interfaces/PluginCompileSources";
import type { PreparedTrackLookup } from "@/Application/Audio/Interfaces/PreparedTrackLookup";
import type { RenderPlanWarning } from "@/Application/Audio/Interfaces/RenderPlanWarning";
import type { TakeClipJobs } from "@/Application/Audio/Interfaces/TakeClipJobs";
import type { TakeClipPreparer } from "@/Application/Audio/Interfaces/TakeClipPreparer";
import { RenderPlanCompiler } from "@/Application/Audio/Models/RenderPlanCompiler";
import type { StemMeasurementStore } from "@/Application/Audio/Models/StemMeasurementStore";
import type { ContentLookup } from "@/Application/Content/Interfaces/ContentLookup";
import { ContentCatalog } from "@/Application/Content/Models/ContentCatalog";
import type { StemAnalysisItem } from "@/Application/Ports/Interfaces/AnalysisPort";
import { ExpansionEngine } from "@/Domain/Music/Expansion/Models/ExpansionEngine";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import type { ProjectDependencyLock } from "@/Domain/Project/Types/ProjectDependencyLock";

import type { PlaybackCompilation } from "../Interfaces/PlaybackCompilation";
import type { PlaybackSources } from "../Interfaces/PlaybackSources";

export class PlaybackCompiler
{
  private readonly dependencies: () => readonly ProjectDependencyLock[];
  private readonly content: () => ContentLookup;
  private readonly sounds: () => ReadonlyMap<string, string>;
  private readonly samples: () => ReadonlySet<string>;
  private readonly stems: StemMeasurementStore | null;
  private readonly plugins: (() => PluginCompileSources) | null;
  private readonly takes: TakeClipPreparer | null;
  private readonly prepared: PreparedTrackLookup | null;
  private compilationWarnings: readonly RenderPlanWarning[] = [];
  private automixReport: AutoMixReport | null = null;

  constructor(sources: PlaybackSources = {}, prepared: PreparedTrackLookup | null = null)
  {
    this.dependencies = sources.dependencies ?? ((): readonly ProjectDependencyLock[] => []);
    this.content = sources.content ?? ((): ContentLookup => ContentCatalog.EMPTY);
    this.sounds = sources.sounds ?? ((): ReadonlyMap<string, string> => new Map());
    this.samples = sources.samples ?? ((): ReadonlySet<string> => new Set());
    this.stems = sources.stems ?? null;
    this.plugins = sources.plugins ?? null;
    this.takes = sources.takes ?? null;
    this.prepared = prepared === null ? null : PlaybackCompiler.holding(prepared);
    this.stems?.onTransientFailure((reason) => this.prepared?.forgetMissing?.(reason));
  }

  private static holding(lookup: PreparedTrackLookup & { opens?(track: string): boolean }): PreparedTrackLookup
  {
    return {
      get mode()
      {
        return lookup.mode;
      },
      live: (track) => lookup.live(track),
      find: (key) => lookup.find(key),
      forgetMissing: (message) => lookup.forgetMissing?.(message) ?? false,
      waiting: (track) => lookup.opens?.(track) === true,
    };
  }

  compile(text: string): PlaybackCompilation | null
  {
    try {
      const score = ScoreParser.parse({ text });
      const performed = ExpansionEngine.expand(score);

      const compiled = RenderPlanCompiler.compile({
        score,
        performed,
        dependencies: this.dependencies(),
        content: this.content(),
        sounds: this.sounds(),
        projectSamples: this.samples(),
        stems: this.stems,
        plugins: this.plugins?.() ?? null,
        takes: this.takes,
        prepared: this.prepared,
      });

      this.compilationWarnings = compiled.warnings;
      this.automixReport = compiled.automix;

      return { plan: compiled.plan, score, performed, pending: compiled.automix.pending, takes: compiled.takes, renderAhead: compiled.renderAhead, effectInserts: compiled.effectInserts };
    } catch (error) {
      console.warn("[nodaw] RenderPlan compile failed", error);

      return null;
    }
  }

  warnings(): readonly RenderPlanWarning[]
  {
    return this.compilationWarnings;
  }

  automix(): AutoMixReport | null
  {
    return this.automixReport;
  }

  measure(pending: readonly StemAnalysisItem[], channel: string | null = PLAYBACK_STEM_CHANNEL): Promise<boolean>
  {
    return this.stems?.measure(pending, channel) ?? Promise.resolve(false);
  }

  prepareTakes(jobs: TakeClipJobs, waitForClean = false, signal?: AbortSignal): Promise<boolean>
  {
    return this.takes?.prepare(jobs, { waitForClean, ...(signal === undefined ? {} : { signal }) }) ?? Promise.resolve(false);
  }

  clear(): void
  {
    this.compilationWarnings = [];
    this.automixReport = null;
    this.stems?.forgetTracks();
  }
}
