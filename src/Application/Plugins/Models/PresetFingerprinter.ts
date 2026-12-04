import type { PluginHostPort } from "@/Application/Ports/Interfaces/PluginHostPort";

import { PRESET_FAILURES_TO_REMEMBER } from "../Config/PresetMeasureConfig";
import type { IndexedPreset } from "../Interfaces/IndexedPreset";
import type { PluginRepositoryLike } from "../Interfaces/PluginRepositoryLike";
import type { PresetMeasureProgress } from "../Interfaces/PresetMeasureProgress";
import { PlaybackPause } from "./PlaybackPause";
import type { PluginIndex } from "./PluginIndex";
import { PresetMeasurability } from "./PresetMeasurability";
import { PresetMeasureQueue } from "./PresetMeasureQueue";
import { PresetOrigin } from "./PresetOrigin";
import { PresetSessionFailures } from "./PresetSessionFailures";

export class PresetFingerprinter
{
  private static readonly WORKERS = 2;

  private readonly index: PluginIndex;
  private readonly host: Pick<PluginHostPort, "describePluginSound" | "describePluginEffect" | "cancelPluginMeasure">;
  private readonly repository: PluginRepositoryLike | null;
  private readonly pauseMs: number;
  private readonly queue = new PresetMeasureQueue();
  private readonly failures = new PresetSessionFailures();
  private readonly jobs = new Map<number, IndexedPreset>();
  private readonly listeners = new Set<() => void>();
  private nextJob = 1;
  private running = false;
  private walk: Promise<number> | null = null;
  private stopped = false;
  private readonly playback = new PlaybackPause();

  constructor(index: PluginIndex, host: Pick<PluginHostPort, "describePluginSound" | "describePluginEffect" | "cancelPluginMeasure">, repository: PluginRepositoryLike | null, pauseMs = 500)
  {
    this.index = index;
    this.host = host;
    this.repository = repository;
    this.pauseMs = pauseMs;

    index.subscribe(() => {
      this.failures.forgetStale(this.index);
      this.queue.invalidate();
    });
  }

  async run(): Promise<number>
  {
    if (this.walk !== null) {
      return 0;
    }

    this.running = true;
    this.stopped = false;
    this.notify();
    this.walk = Promise.all(Array.from({ length: PresetFingerprinter.WORKERS }, () => this.work())).then((counts) => counts.reduce((sum, count) => sum + count, 0));

    try {
      return await this.walk;
    } finally {
      this.walk = null;
      this.running = false;
      this.notify();
    }
  }

  stop(): void
  {
    this.stopped = true;
    this.playback.release();

    for (const job of this.jobs.keys()) {
      this.host.cancelPluginMeasure(job).catch((error: unknown) => console.warn("[nodaw] could not cancel a plugin measurement", error));
    }
  }

  async retry(pluginId: string): Promise<void>
  {
    const own = this.index.allPresets().filter((preset) => preset.pluginId === pluginId);
    const failed = own.filter((preset) => this.failures.has(preset.id) || preset.failure !== undefined);
    const silent = own.filter((preset) => PresetMeasurability.silent(this.index, preset));

    this.failures.forget(pluginId, failed.map((preset) => preset.id));
    await this.index.measureAgain(failed.map((preset) => preset.id), silent.map((preset) => preset.id), this.repository);

    if (this.stopped) {
      await this.walk?.catch(() => 0);
    }

    void this.run().catch((error: unknown) => console.warn("[nodaw] plugin preset measurement", error));
  }

  prioritize(presetIds: readonly string[]): void
  {
    const unmeasured = presetIds.filter((id) => {
      const preset = this.index.preset(id);

      return preset !== undefined && !PresetMeasurability.measured(this.index, preset);
    });

    this.queue.prioritize(unmeasured);

    if (unmeasured.length > 0 && this.walk === null && !this.stopped) {
      void this.run().catch((error: unknown) => console.warn("[nodaw] plugin preset measurement", error));
    }
  }

  setPlaying(playing: boolean): void
  {
    this.playback.set(playing);
  }

  progress(): PresetMeasureProgress
  {
    return PresetMeasurability.progress(this.index, { running: this.running, inFlight: [...this.jobs.values()], failed: this.failures.presets });
  }

  subscribe(listener: () => void): () => void
  {
    this.listeners.add(listener);

    return () => this.listeners.delete(listener);
  }

  private async work(): Promise<number>
  {
    let measured = 0;

    while (!this.stopped) {
      await this.playback.wait(() => this.stopped);

      const preset = this.stopped ? null : this.queue.next(() => this.index.allPresets(), (id) => this.index.preset(id), (candidate, requested) => this.eligible(candidate, requested));

      if (preset === null) {
        return measured;
      }

      measured += (await this.measure(preset)) ? 1 : 0;

      if (!this.stopped) {
        await new Promise((resolve) => setTimeout(resolve, this.pauseMs));
      }
    }

    return measured;
  }

  private async measure(preset: IndexedPreset): Promise<boolean>
  {
    const job = this.nextJob;
    const plugin = this.index.plugin(preset.pluginId);

    this.nextJob += 1;
    this.jobs.set(job, preset);
    this.notify();

    try {
      const source = { pluginId: preset.pluginId, file: plugin?.path ?? "", origin: PresetOrigin.of(preset) };

      const effect = plugin?.kind === "effect" ? await this.host.describePluginEffect(source, job) : null;
      const descriptors = effect === null ? await this.host.describePluginSound(source, job) : null;

      if (this.stopped) {
        return false;
      }

      if (effect !== null) {
        await this.index.measuredEffect(preset.id, effect, this.repository, preset);
      } else if (descriptors !== null) {
        await this.index.measured(preset.id, descriptors, this.repository, preset);
      }

      this.failures.measured(preset.pluginId);

      return true;
    } catch (error) {
      if (!this.stopped) {
        await this.failedWith(preset, error instanceof Error ? error.message : String(error));
      }

      return false;
    } finally {
      this.jobs.delete(job);
      this.notify();
    }
  }

  private async failedWith(preset: IndexedPreset, reason: string): Promise<void>
  {
    const pluginVersion = this.index.plugin(preset.pluginId)?.version ?? "";

    this.failures.failed(preset, pluginVersion);
    console.warn(`[nodaw] could not measure plugin preset ${preset.id}: ${reason}`);

    if (PRESET_FAILURES_TO_REMEMBER.some((pattern) => pattern.test(reason))) {
      await this.index.measureFailed(preset.id, { pluginVersion, presetStamp: preset.fileStamp, reason, at: new Date().toISOString() }, this.repository, preset);
    }
  }

  private eligible(candidate: IndexedPreset, requested: boolean): boolean
  {
    const preset = this.index.preset(candidate.id) ?? candidate;
    const inFlight = [...this.jobs.values()].some((job) => job.id === preset.id);

    return PresetMeasurability.measurable(this.index, preset, requested) && !PresetMeasurability.measured(this.index, preset) && !PresetMeasurability.failed(this.index, preset, this.failures.presets)
      && !inFlight
      && !this.failures.gaveUp(preset.pluginId);
  }

  private notify(): void
  {
    for (const listener of this.listeners) {
      listener();
    }
  }
}
