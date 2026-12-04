import { STEM_BATCH_SIZE, STEM_CACHE_ENTRIES, STEM_LATEST_ENTRIES, STEM_REQUEUE_ATTEMPTS, STEM_TRANSIENT_FAILURE } from "@/Application/Audio/Config/AutoMixConfig";
import type { StemMeasurement } from "@/Application/Audio/Interfaces/StemMeasurement";
import type { StemMeasurementJob } from "@/Application/Audio/Interfaces/StemMeasurementJob";
import type { StemMeasurementLookup } from "@/Application/Audio/Interfaces/StemMeasurementLookup";
import type { StemMetrics } from "@/Application/Audio/Types/StemMetrics";
import type { AnalysisPort, StemAnalysisItem } from "@/Application/Ports/Interfaces/AnalysisPort";

export class StemMeasurementStore implements StemMeasurementLookup
{
  private readonly analysis: AnalysisPort | null;
  private readonly measured = new Map<string, StemMetrics>();
  private readonly latest = new Map<string, StemMetrics>();
  private readonly failures = new Map<string, string>();
  private readonly inFlight = new Map<string, Promise<ReadonlySet<string>>>();
  private readonly queued: StemMeasurementJob[] = [];
  private readonly transientListeners = new Set<(reason: string) => void>();
  private running: StemMeasurementJob | null = null;
  private queue: Promise<void> = Promise.resolve();
  private epoch = 0;

  constructor(analysis: AnalysisPort | null)
  {
    this.analysis = analysis;
  }

  find(key: string, identity: string): StemMeasurement | null
  {
    const metrics = this.measured.get(key);

    if (metrics !== undefined) {
      return { metrics, fresh: true };
    }

    const previous = this.latest.get(identity);

    return previous === undefined ? null : { metrics: previous, fresh: false };
  }

  failure(key: string): string | null
  {
    return this.failures.get(key) ?? null;
  }

  async measure(items: readonly StemAnalysisItem[], channel: string | null = null): Promise<boolean>
  {
    await this.recall(items);

    if (channel !== null) {
      this.supersede(channel, items);
    }

    const needed = (item: StemAnalysisItem): boolean => !this.measured.has(item.key) && !this.failures.has(item.key);
    let wanted = items.filter(needed);

    for (let attempt = 0; wanted.length > 0 && attempt < (channel === null ? STEM_REQUEUE_ATTEMPTS : 1); attempt += 1) {
      const started = wanted.filter((item) => !this.inFlight.has(item.key));

      for (let start = 0; start < started.length; start += STEM_BATCH_SIZE) {
        this.enqueue(started.slice(start, start + STEM_BATCH_SIZE), channel);
      }

      const outcomes = await Promise.all([...new Set(wanted.map((item) => this.inFlight.get(item.key)))]);
      const dropped = new Set(outcomes.flatMap((left) => [...(left ?? [])]));

      wanted = wanted.filter((item) => needed(item) && (dropped.has(item.key) || this.inFlight.has(item.key)));
    }

    return items.some((item) => this.measured.has(item.key));
  }

  private async recall(items: readonly StemAnalysisItem[]): Promise<void>
  {
    const unknown = items.filter((item) => !this.measured.has(item.key) && !this.failures.has(item.key) && !this.inFlight.has(item.key));

    if (unknown.length === 0 || this.analysis === null) {
      return;
    }

    const epoch = this.epoch;
    const kept = await this.analysis.cachedStems(unknown.map((item) => item.key)).catch(() => []);

    for (const result of kept) {
      const identity = unknown.find((item) => item.key === result.key)?.identity;

      if (result.metrics !== null && identity !== undefined) {
        this.remember(result.key, identity, result.metrics, epoch);
      }
    }
  }

  private remember(key: string, identity: string, metrics: StemMetrics, epoch: number): void
  {
    StemMeasurementStore.bounded(this.measured, key, metrics, STEM_CACHE_ENTRIES);

    if (epoch === this.epoch) {
      StemMeasurementStore.bounded(this.latest, identity, metrics, STEM_LATEST_ENTRIES);
    }
  }

  forgetTracks(): void
  {
    this.latest.clear();
    this.epoch += 1;
  }

  private supersede(channel: string, items: readonly StemAnalysisItem[]): void
  {
    const running = this.running;
    const asked = new Set(items.map((item) => item.key));

    if (running?.channel === channel && !running.batch.some((item) => asked.has(item.key))) {
      void this.analysis?.cancelStems(channel).catch(() => undefined);
    }

    for (const job of this.queued.filter((candidate) => candidate.channel === channel && !candidate.started)) {
      job.superseded = true;

      for (const item of job.batch) {
        this.inFlight.delete(item.key);
        job.dropped.add(item.key);
      }
    }
  }

  private enqueue(batch: readonly StemAnalysisItem[], channel: string | null): void
  {
    const job: StemMeasurementJob = { batch, channel, epoch: this.epoch, started: false, superseded: false, dropped: new Set() };
    const run = this.queue.then(() => this.run(job));

    this.queue = run.then(() => undefined);
    this.queued.push(job);

    for (const item of batch) {
      this.inFlight.set(item.key, run);
    }
  }

  private async run(job: StemMeasurementJob): Promise<ReadonlySet<string>>
  {
    this.queued.splice(this.queued.indexOf(job), 1);

    if (job.superseded) {
      return job.dropped;
    }

    job.started = true;
    this.running = job;

    try {
      await this.request(job);
    } finally {
      this.running = null;

      for (const item of job.batch) {
        this.inFlight.delete(item.key);
      }
    }

    return job.dropped;
  }

  private async request(job: StemMeasurementJob): Promise<void>
  {
    if (this.analysis === null) {
      this.fail(job.batch, "stem analysis is not available");

      return;
    }

    try {
      const results = await this.analysis.analyzeStems(job.batch, job.channel);

      for (const result of results) {
        if (result.cancelled === true) {
          job.dropped.add(result.key);

          continue;
        }

        const identity = job.batch.find((item) => item.key === result.key)?.identity;

        if (result.metrics === null || identity === undefined) {
          this.fail([{ key: result.key }], result.error ?? "the stem did not render");

          continue;
        }

        this.remember(result.key, identity, result.metrics, job.epoch);
      }
    } catch (error: unknown) {
      this.fail(job.batch, error instanceof Error ? error.message : String(error));
    }
  }

  onTransientFailure(listener: (reason: string) => void): () => void
  {
    this.transientListeners.add(listener);

    return () => this.transientListeners.delete(listener);
  }

  private fail(batch: readonly Pick<StemAnalysisItem, "key">[], reason: string): void
  {
    if (STEM_TRANSIENT_FAILURE.test(reason)) {
      for (const listener of this.transientListeners) {
        listener(reason);
      }

      return;
    }

    for (const item of batch) {
      StemMeasurementStore.bounded(this.failures, item.key, reason, STEM_CACHE_ENTRIES);
    }
  }

  private static bounded<T>(cache: Map<string, T>, key: string, value: T, limit: number): void
  {
    cache.delete(key);

    if (cache.size >= limit) {
      const oldest = cache.keys().next().value;

      if (oldest !== undefined) {
        cache.delete(oldest);
      }
    }

    cache.set(key, value);
  }
}
