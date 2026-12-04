import { TAKE_ROUNDS } from "@/Application/Audio/Config/AudioPlanConfig";
import { MIX_ROUNDS } from "@/Application/Audio/Config/AutoMixConfig";
import type { AutoMixReport } from "@/Application/Audio/Interfaces/AutoMixReport";
import type { PlaybackQuality } from "@/Application/Audio/Interfaces/PlaybackQuality";
import type { PlaybackSources } from "@/Application/Audio/Interfaces/PlaybackSources";
import type { RenderPlanWarning } from "@/Application/Audio/Interfaces/RenderPlanWarning";
import type { TakeClipJobs } from "@/Application/Audio/Interfaces/TakeClipJobs";
import { LoopRangeResolver } from "@/Application/Audio/Models/LoopRangeResolver";
import { PlanPackChanges } from "@/Application/Audio/Models/PlanPackChanges";
import { PlanPluginNodes } from "@/Application/Audio/Models/PlanPluginNodes";
import { PlaybackAudition } from "@/Application/Audio/Models/PlaybackAudition";
import { PlaybackCompiler } from "@/Application/Audio/Models/PlaybackCompiler";
import { PlaybackExportBarrier } from "@/Application/Audio/Models/PlaybackExportBarrier";
import { PlaybackPreparation } from "@/Application/Audio/Models/PlaybackPreparation";
import { PlaybackQualityReducer } from "@/Application/Audio/Models/PlaybackQualityReducer";
import { PlaybackRenderAhead } from "@/Application/Audio/Models/PlaybackRenderAhead";
import { PlaybackSpectrumTap } from "@/Application/Audio/Models/PlaybackSpectrumTap";
import { PlaybackTrackMix } from "@/Application/Audio/Models/PlaybackTrackMix";
import { RenderPlanDiffer } from "@/Application/Audio/Models/RenderPlanDiffer";
import { StudioReadiness } from "@/Application/Audio/Models/StudioReadiness";
import type { RenderPlan } from "@/Application/Audio/Types/RenderPlan";
import type { StemAnalysisItem } from "@/Application/Ports/Interfaces/AnalysisPort";
import type { EnginePort } from "@/Application/Ports/Interfaces/EnginePort";
import type { EngineTelemetry } from "@/Application/Ports/Interfaces/EngineTelemetry";
import type { PerformedScore } from "@/Domain/Music/Expansion/Types/PerformedTypes";
import type { Score } from "@/Domain/Music/Score/Types/ScoreAst";

export class PlaybackSession
{
  private readonly engine: EnginePort;
  private readonly compiler: PlaybackCompiler;
  private readonly exportBarrier: PlaybackExportBarrier;
  readonly audition: PlaybackAudition;
  readonly trackMix: PlaybackTrackMix;
  readonly renderAhead: PlaybackRenderAhead;
  readonly spectrum: PlaybackSpectrumTap;
  readonly preparation = new PlaybackPreparation();
  readonly readiness: StudioReadiness;
  private plan: RenderPlan | null = null;
  private quality: PlaybackQuality = "high";
  private score: Score | null = null;
  private performed: PerformedScore | null = null;
  private planRevision: number | null = null;
  private generation = -1;
  private chain: Promise<unknown> = Promise.resolve();
  private loadedText: string | null = null;
  private trialText: string | null = null;
  private remixing: Promise<void> = Promise.resolve();
  private readonly remixListeners = new Set<() => void>();
  private takeJobs: TakeClipJobs = { clips: [], clean: [], analyses: [] };
  private recompiling: Promise<void> | null = null;

  constructor(engine: EnginePort, sources: PlaybackSources = {})
  {
    this.engine = engine;
    this.renderAhead = new PlaybackRenderAhead(sources.renderAhead ?? null, () => this.recompile(), sources.project);
    this.compiler = new PlaybackCompiler(sources, this.renderAhead.store);
    this.readiness = new StudioReadiness(this.preparation, this.renderAhead.store);
    this.exportBarrier = new PlaybackExportBarrier({ settle: () => this.settle(), recompile: () => this.recompile() }, this.renderAhead.store, this.compiler);
    this.audition = new PlaybackAudition(() => this.plan, (target) => this.pushPlanToEngine(target));
    this.trackMix = new PlaybackTrackMix(engine, (track) => this.plan?.tracks.find((candidate) => candidate.id === track));
    this.spectrum = new PlaybackSpectrumTap(engine);
  }

  async load(text: string, revision: number | null = null): Promise<boolean>
  {
    return this.preparation.track(() =>
      this.enqueue(() => {
        if (this.trialText !== null && text === this.loadedText) {
          return this.applyText(this.trialText, this.planRevision, false);
        }

        this.trialText = null;

        return this.applyText(text, revision, true);
      })
    );
  }

  async preview(text: string | null): Promise<boolean>
  {
    return this.enqueue(() => {
      this.trialText = text;

      if (text !== null) {
        return this.applyText(text, this.planRevision, false);
      }

      return this.loadedText !== null && this.applyText(this.loadedText, this.planRevision, true);
    });
  }

  private async applyText(text: string, revision: number | null, measure: boolean): Promise<boolean>
  {
    const compiled = measure ? await this.renderAhead.compiled(() => this.compiler.compile(text)) : this.compiler.compile(text);

    if (compiled === null) {
      return false;
    }

    const remix = revision !== null && revision === this.planRevision;

    const pending = this.renderAhead.measurable(compiled.pending);

    if (measure && remix && this.plan !== null && pending.length > 0 && compiled.takes.clips.length === 0 && compiled.takes.analyses.length === 0) {
      this.remixing = this.remixWhenMeasured(text, revision, pending, compiled.takes, true).catch(() => undefined);

      return true;
    }

    // A new real plan always wins: restore the current plan before diffing so an active audition cannot corrupt the diff base.
    if (this.audition.active !== null && this.plan !== null) {
      await this.pushPlanToEngine(this.plan);
      this.audition.end();
    }

    const status = await this.engine.playbackStatus().catch(() => null);
    const nativeAlive = status !== null && status.hasPlan && status.generation === this.generation;

    try {
      this.preparation.expect(PlanPluginNodes.of(compiled.plan));
      await this.apply(compiled.plan, nativeAlive);
    } catch (error) {
      const stems = PlaybackRenderAhead.stems(compiled.plan);

      if (stems.length === 0) {
        throw error;
      }

      this.renderAhead.store.forget(stems);

      return this.applyText(text, revision, measure);
    }

    if (this.plan !== null && this.plan.hash !== compiled.plan.hash && !remix) {
      this.audition.record(this.planRevision, this.plan);
      this.planRevision = revision;
    } else if (this.plan === null) {
      this.planRevision = revision;
    }

    this.plan = compiled.plan;
    this.score = compiled.score;
    this.performed = compiled.performed;

    await this.trackMix.reapply();
    await this.spectrum.follow(compiled);

    if (measure) {
      this.loadedText = text;
    }

    this.takeJobs = compiled.takes;

    if (measure) {
      this.renderAhead.request(compiled.renderAhead);
    }

    const measurable = this.renderAhead.measurable(compiled.pending);

    if (measure && (measurable.length > 0 || compiled.takes.clips.length > 0 || compiled.takes.analyses.length > 0 || compiled.takes.clean.length > 0)) {
      this.remixing = this.remixWhenMeasured(text, revision, measurable, compiled.takes).catch(() => undefined);
    }

    return true;
  }

  // Runs in the load queue and reads the text there, so a newer queued edit is never replaced by the older text.
  recompile(): Promise<void>
  {
    if (this.recompiling !== null) {
      return this.recompiling;
    }

    const queued = this.enqueue(async () => {
      this.recompiling = null;

      const text = this.trialText ?? this.loadedText;

      return text !== null && (await this.applyText(text, this.planRevision, this.trialText === null));
    });

    this.recompiling = queued.then((loaded) => {
      if (loaded) {
        this.notifyRemix();
      }
    });

    return this.recompiling;
  }

  automix(): AutoMixReport | null
  {
    return this.compiler.automix();
  }

  async whenMixed(signal?: AbortSignal): Promise<void>
  {
    await this.exportBarrier.wait(signal);

    if (this.takeJobs.clean.length > 0 && (await this.compiler.prepareTakes(this.takeJobs, true, signal))) {
      await this.recompile();
      await this.settle();
    }
  }

  private async settle(): Promise<void>
  {
    for (let round = 0; round < MIX_ROUNDS + TAKE_ROUNDS; round += 1) {
      const current = this.remixing;

      await current;

      if (this.remixing === current) {
        return;
      }
    }
  }

  private async remixWhenMeasured(text: string, revision: number | null, pending: readonly StemAnalysisItem[], takes: TakeClipJobs, held = false): Promise<void>
  {
    const prepared = await this.compiler.prepareTakes(takes);
    const changed = prepared || (await this.compiler.measure(pending));

    // Checked in the load queue: an edit queued meanwhile wins over this remix.
    if ((changed || held) && (await this.enqueue(() => this.trialText === null && this.loadedText === text && this.applyText(text, revision, true)))) {
      this.notifyRemix();
    }
  }

  private notifyRemix(): void
  {
    for (const listener of this.remixListeners) {
      listener();
    }
  }

  subscribeRemix(listener: () => void): () => void
  {
    this.remixListeners.add(listener);

    return () => this.remixListeners.delete(listener);
  }

  async play(): Promise<void>
  {
    await this.enqueue(async () => {
      const status = await this.engine.playbackStatus().catch(() => null);
      const start = LoopRangeResolver.playStart(status);

      if (start !== null) {
        await this.engine.playbackSeek(start);
      }

      await this.engine.playbackPlay();
    });
  }

  async pause(): Promise<void>
  {
    await this.enqueue(() => this.engine.playbackPause());
  }

  async stop(): Promise<void>
  {
    await this.enqueue(async () => {
      await this.engine.playbackStop();

      const status = await this.engine.playbackStatus().catch(() => null);

      if (status?.loopStart !== null && status?.loopStart !== undefined) {
        await this.engine.playbackSeek(status.loopStart);
      }
    });
  }

  // A full load, not a diff: a diff against the canonical plan would leave stale graph state on the engine.
  async previewPlan(plan: RenderPlan): Promise<void>
  {
    await this.enqueue(async () => {
      await this.reload(plan);
      await this.engine.playbackSeek(0);
      await this.engine.playbackPlay();
    });
  }

  async endPreview(): Promise<void>
  {
    await this.enqueue(async () => {
      await this.engine.playbackStop();

      if (this.plan !== null) {
        await this.reload(this.plan);
        await this.trackMix.reapply();
      }
    });
  }

  async seek(frame: number): Promise<void>
  {
    await this.enqueue(() => this.engine.playbackSeek(Math.max(0, Math.round(frame))));
  }

  async loopSection(section: string, occurrence?: number | null, variant?: string | null): Promise<boolean>
  {
    const score = this.score;
    const performed = this.performed;

    if (score === null || performed === null) {
      return false;
    }

    const range = LoopRangeResolver.resolve(score, performed, { section, occurrence, variant });

    if (range === null) {
      return false;
    }

    await this.enqueue(() => this.engine.playbackSetLoop({ start: range.startFrame, end: range.endFrame }));

    return true;
  }

  async clearLoop(): Promise<void>
  {
    await this.enqueue(() => this.engine.playbackSetLoop(null));
  }

  async loopFrames(startFrame: number, endFrame: number): Promise<boolean>
  {
    const start = Math.max(0, Math.round(startFrame));
    const end = Math.round(endFrame);

    if (!Number.isFinite(startFrame) || !Number.isFinite(endFrame) || end <= start) {
      return false;
    }

    await this.enqueue(() => this.engine.playbackSetLoop({ start, end }));

    return true;
  }

  async setBufferFrames(frames: number): Promise<void>
  {
    await this.enqueue(() => this.engine.playbackSetBuffer(frames));
  }

  async setQuality(quality: PlaybackQuality): Promise<void>
  {
    await this.enqueue(async () => {
      this.quality = quality;
      await this.engine.playbackSetQuality(quality);

      if (this.plan !== null) {
        await this.engine.playbackApplyDiffs([{ kind: "replacePlan", plan: this.engineView(this.plan) }]);
      }
    });
  }

  subscribeTelemetry(listener: (telemetry: EngineTelemetry) => void): Promise<() => void>
  {
    return this.engine.listenForEngineTelemetry(listener);
  }

  async reset(): Promise<void>
  {
    await this.enqueue(() => {
      this.plan = null;
      this.score = null;
      this.performed = null;
      this.planRevision = null;
      this.loadedText = null;
      this.trialText = null;
      this.takeJobs = { clips: [], clean: [], analyses: [] };
      this.generation = -1;
      this.trackMix.clear();
      this.compiler.clear();
      this.audition.clear();
      this.renderAhead.reset();
    });
  }

  status(): ReturnType<EnginePort["playbackStatus"]>
  {
    return this.engine.playbackStatus();
  }

  warnings(): readonly RenderPlanWarning[]
  {
    return this.compiler.warnings();
  }

  currentPlan(): RenderPlan | null
  {
    return this.plan;
  }

  exportPlan(): RenderPlan | null
  {
    const plan = this.audition.active ?? this.plan;

    return plan === null ? null : this.trackMix.snapshot(plan);
  }

  currentPerformed(): PerformedScore | null
  {
    return this.performed;
  }

  previousPlan(): RenderPlan | null
  {
    return this.audition.previous();
  }

  pinBaseline(): void
  {
    this.audition.pinBaseline();
  }

  async unpinBaseline(): Promise<void>
  {
    await this.enqueue(() => this.audition.unpin());
  }

  async auditionToggle(): Promise<"previous" | "current" | "none">
  {
    return this.enqueue(() => this.audition.toggle());
  }

  async auditionBefore(revision: number | null = null): Promise<"previous" | "none">
  {
    if (revision === null) {
      return this.enqueue(() => this.audition.playBefore());
    }

    const target = this.audition.before(revision);

    if (target === null) {
      return "none";
    }

    await this.enqueue(() => this.audition.playPlan(target));

    return "previous";
  }

  async auditionAfter(revision: number | null = null): Promise<"current" | "none">
  {
    if (revision === null || revision === this.planRevision) {
      return this.enqueue(() => this.audition.playAfter());
    }

    const target = this.audition.at(revision);

    if (target === null) {
      return "none";
    }

    await this.enqueue(() => this.audition.playPlan(target));

    return "current";
  }

  private async apply(plan: RenderPlan, nativeAlive: boolean): Promise<void>
  {
    if (this.plan === null || !nativeAlive || PlanPackChanges.any(this.plan, plan)) {
      await this.reload(plan);

      return;
    }

    const diffs = RenderPlanDiffer.diff(this.engineView(this.plan), this.engineView(plan));

    if (diffs.length > 0) {
      try {
        await this.engine.playbackApplyDiffs(diffs);
      } catch {
        await this.reload(plan);
      }
    }
  }

  private async reload(plan: RenderPlan): Promise<void>
  {
    await this.engine.playbackLoadPlan(this.engineView(plan));

    const status = await this.engine.playbackStatus().catch(() => null);

    this.generation = status?.generation ?? this.generation + 1;
  }

  private async pushPlanToEngine(target: RenderPlan): Promise<void>
  {
    const diffs = this.plan === null ? [] : RenderPlanDiffer.diff(this.engineView(this.plan), this.engineView(target));

    if (diffs.length > 0) {
      try {
        await this.engine.playbackApplyDiffs(diffs);
      } catch {
        await this.reload(target);
      }
    }

    await this.trackMix.reapply();
  }

  private engineView(plan: RenderPlan): RenderPlan
  {
    return this.trackMix.snapshot(PlaybackQualityReducer.reduce(plan, this.quality));
  }

  private enqueue<T>(operation: () => Promise<T> | T): Promise<T>
  {
    const next = this.chain.then(operation, operation);

    this.chain = next.then(() => undefined, () => undefined);

    return next;
  }
}
