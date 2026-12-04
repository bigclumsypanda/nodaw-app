import type { BouncedTrack, RenderAheadPort, RenderAheadUsage } from "@/Application/Ports/Interfaces/RenderAheadPort";

import { RENDER_AHEAD_DEMAND_WAIT_MS, RENDER_AHEAD_MISSING_STEM, RENDER_AHEAD_READY_ENTRIES, RENDER_AHEAD_RETRY_MS } from "../Config/RenderAheadConfig";
import type { PreparedTrackLookup } from "../Interfaces/PreparedTrackLookup";
import type { RenderAheadReport } from "../Interfaces/RenderAheadReport";
import type { RenderAheadSnapshot } from "../Interfaces/RenderAheadSnapshot";
import type { RenderAheadTrack } from "../Interfaces/RenderAheadTrack";
import type { RenderAheadLiveReason } from "../Types/RenderAheadLiveReason";
import type { RenderAheadMode } from "../Types/RenderAheadMode";
import { RenderAheadDemands } from "./RenderAheadDemands";
import { RenderAheadDisk } from "./RenderAheadDisk";
import { RenderAheadHolds } from "./RenderAheadHolds";
import { RenderAheadLiveTracks } from "./RenderAheadLiveTracks";
import { RenderAheadMemoryRetries } from "./RenderAheadMemoryRetries";
import { RenderAheadOpening } from "./RenderAheadOpening";
import { RenderAheadPins } from "./RenderAheadPins";

export class RenderAheadStore implements PreparedTrackLookup
{
  private readonly port: RenderAheadPort | null;
  private readonly workers: number;
  private readonly urgentWorkers: number;
  private currentMode: RenderAheadMode = "auto";
  private readonly ready = new Map<string, BouncedTrack>();
  private readonly failed = new Map<string, number>();
  private readonly running = new Map<string, { readonly job: number; readonly track: string; readonly urgent: boolean; upgraded: boolean }>();
  private readonly demands = new RenderAheadDemands();
  private readonly memoryRetries = new RenderAheadMemoryRetries();
  private readonly holds = new RenderAheadHolds();
  readonly liveTracks = new RenderAheadLiveTracks();
  private queue: RenderAheadTrack[] = [];
  private wanted: readonly RenderAheadTrack[] = [];
  private playing: ReadonlySet<string> = new Set();
  private nextJob = 1;
  private readonly opening = new RenderAheadOpening();
  private readonly pins: RenderAheadPins;
  readonly disk: RenderAheadDisk;
  private state: RenderAheadSnapshot = { mode: "auto", tracks: new Map(), done: 0, total: 0, opening: null };
  private readonly listeners = new Set<() => void>();
  private readonly preparedListeners = new Set<() => void>();

  constructor(port: RenderAheadPort | null, workers = 1, urgentWorkers = workers, project: () => string | null = () => null)
  {
    this.port = port;
    this.disk = new RenderAheadDisk(port, project);
    this.pins = new RenderAheadPins(port, project);
    this.workers = Math.max(1, workers);
    this.urgentWorkers = Math.max(this.workers, urgentWorkers);
  }

  get mode(): RenderAheadMode
  {
    return this.port === null ? "off" : this.currentMode;
  }

  live(track: string): boolean
  {
    return this.liveTracks.live(track);
  }

  find(key: string): string | null
  {
    return this.ready.get(key)?.path ?? null;
  }

  awaits(track: string): boolean
  {
    return this.opening.awaits(track, this.wanted, (key) => this.settled(key));
  }

  unprepared(): RenderAheadTrack[]
  {
    return this.wanted.filter((track) => !this.playing.has(track.track) && (this.failed.get(track.request.key) ?? 0) <= Date.now());
  }

  holdsSilent(): boolean
  {
    return this.wanted.some((track) => !this.playing.has(track.track) && this.opens(track.track));
  }

  opens(track: string): boolean
  {
    return this.opening.awaiting || this.awaits(track);
  }

  preparing(track: string): boolean
  {
    const key = this.wanted.find((candidate) => candidate.track === track)?.request.key;

    return key !== undefined && !this.settled(key) && this.holds.holds(key);
  }

  holdEnds(): number | null
  {
    return this.holds.earliest(this.wanted.map((track) => track.request.key).filter((key) => !this.settled(key)));
  }

  async prepareNow(tracks: readonly RenderAheadTrack[], signal?: AbortSignal): Promise<boolean>
  {
    const port = this.port;
    const pending = tracks.filter((track) => !this.ready.has(track.request.key) && (this.failed.get(track.request.key) ?? 0) <= Date.now());

    if (port === null || this.mode === "off" || pending.length === 0) {
      return false;
    }

    const waits = pending.map((track) => this.demands.wait(track.request.key));

    for (const track of pending) {
      const key = track.request.key;
      const running = this.running.get(key);

      this.demands.add(track);

      if (running === undefined) {
        this.queue = [track, ...this.queue.filter((queued) => queued.request.key !== key)];
      } else if (!running.urgent && !running.upgraded) {
        running.upgraded = true;
        void port.cancelBounce(running.job).catch(() => undefined);
      }
    }

    this.pump();
    this.publish();

    try {
      await RenderAheadDemands.within(Promise.all(waits.map((wait) => wait.done)), RENDER_AHEAD_DEMAND_WAIT_MS, signal);
    } finally {
      for (const [index, track] of pending.entries()) {
        waits[index]?.leave();
        this.demands.release(track.request.key);
      }
    }

    return pending.some((track) => this.ready.has(track.request.key));
  }

  lease(paths: readonly string[]): Promise<() => void>
  {
    return this.disk.lease(paths);
  }

  request(report: RenderAheadReport): void
  {
    if (this.port === null) {
      return;
    }

    const demanded = this.demands.list();
    const keys = new Set([...report.tracks, ...demanded].map((track) => track.request.key));
    const now = Date.now();

    this.wanted = report.tracks;
    this.playing = new Set(report.prepared);
    this.forgetUnwanted(keys);
    this.holds.follow(report.tracks, now);

    this.opening.take(report.tracks);
    this.pins.pin(report.tracks);

    for (const [key, running] of this.running) {
      if (!keys.has(key)) {
        void this.port.cancelBounce(running.job).catch(() => undefined);
      }
    }

    const unique = new Map([...demanded, ...report.tracks].map((track) => [track.request.key, track]));

    this.queue = [...unique.values()]
      .filter((track) => !this.ready.has(track.request.key) && !this.running.has(track.request.key) && (this.failed.get(track.request.key) ?? 0) <= now)
      .sort((left, right) => Number(this.demands.has(right.request.key)) - Number(this.demands.has(left.request.key)) || right.weight - left.weight);

    this.pump();
    this.publish();
  }

  setMode(mode: RenderAheadMode): void
  {
    if (mode === this.currentMode) {
      return;
    }

    this.currentMode = mode;

    if (mode === "off") {
      this.request({ tracks: [], prepared: [] });
    }

    this.publish();
    this.notifyPrepared();
  }

  keepLive(track: string, live: boolean, reason: RenderAheadLiveReason): void
  {
    if (this.liveTracks.set(track, live, reason)) {
      this.publish();
      this.notifyPrepared();
    }
  }

  forget(paths: readonly string[]): void
  {
    for (const [key, bounced] of this.ready) {
      if (paths.includes(bounced.path)) {
        this.ready.delete(key);
      }
    }

    this.notifyPrepared();
  }

  forgetMissing(message: string): boolean
  {
    const key = RENDER_AHEAD_MISSING_STEM.exec(message)?.[1];
    const paths = key === undefined ? [] : [...this.ready.values()].map((bounced) => bounced.path).filter((path) => path.includes(key));

    if (paths.length === 0) {
      return false;
    }

    this.forget(paths);

    return true;
  }

  beginSong(): void
  {
    this.opening.begin();
    this.publish();
  }

  skipOpening(): void
  {
    this.opening.skip();
    this.publish();
    this.notifyPrepared();
  }

  adopt(key: string, bounced: BouncedTrack | null): boolean
  {
    if (bounced === null) {
      return this.ready.delete(key);
    }

    const known = this.ready.get(key)?.path === bounced.path;

    this.ready.set(key, bounced);
    this.queue = this.queue.filter((queued) => queued.request.key !== key);
    this.demands.settle(key);

    return !known;
  }

  clear(): Promise<RenderAheadUsage>
  {
    this.ready.clear();
    this.notifyPrepared();

    return this.disk.clear();
  }

  snapshot(): RenderAheadSnapshot
  {
    return this.state;
  }

  subscribe(listener: () => void): () => void
  {
    this.listeners.add(listener);

    return () => this.listeners.delete(listener);
  }

  onPrepared(listener: () => void): () => void
  {
    this.preparedListeners.add(listener);

    return () => this.preparedListeners.delete(listener);
  }

  private forgetUnwanted(keys: ReadonlySet<string>): void
  {
    for (const key of this.failed.keys()) {
      if (!keys.has(key)) {
        this.failed.delete(key);
      }
    }

    for (const key of this.ready.keys()) {
      if (this.ready.size <= RENDER_AHEAD_READY_ENTRIES) {
        return;
      }

      if (!keys.has(key)) {
        this.ready.delete(key);
      }
    }
  }

  private pump(): void
  {
    for (let next = this.queue[0]; next !== undefined; next = this.queue[0]) {
      const urgent = this.opening.active || this.demands.has(next.request.key);

      if (this.running.size >= (urgent ? this.urgentWorkers : this.workers)) {
        return;
      }

      this.queue.shift();
      void this.prepare(next);
    }
  }

  private async prepare(track: RenderAheadTrack): Promise<void>
  {
    const port = this.port;
    const key = track.request.key;

    if (port === null) {
      return;
    }

    const job = this.nextJob;
    const running = { job, track: track.track, urgent: this.opening.active || this.demands.has(key), upgraded: false };

    this.nextJob += 1;
    this.running.set(key, running);
    this.publish();

    try {
      const bounced = await port.bounceTrack(job, track.request, running.urgent, this.disk.project());

      this.ready.set(key, bounced);
      this.memoryRetries.forget(key);
      this.notifyPrepared();
      this.disk.changed();
    } catch (error) {
      if (running.upgraded) {
        this.queue.unshift(track);
      } else if (this.memoryRetries.retry(key, error, () => this.requeue(track))) {
        // Out of memory for its plugin: it starts again shortly and its waiters keep waiting.
      } else if (this.demands.has(key) || this.wanted.some((wanted) => wanted.request.key === key)) {
        console.warn(`[nodaw] could not prepare track ${track.track}`, error);
        this.failed.set(key, Date.now() + RENDER_AHEAD_RETRY_MS);
        this.notifyPrepared();
      }
    } finally {
      this.running.delete(key);

      if (this.settled(key)) {
        this.demands.settle(key);
      }

      this.pump();
      this.publish();
    }
  }

  private requeue(track: RenderAheadTrack): void
  {
    const key = track.request.key;
    const needed = this.demands.has(key) || this.wanted.some((wanted) => wanted.request.key === key);

    if (needed && !this.ready.has(key) && !this.running.has(key) && !this.queue.some((queued) => queued.request.key === key)) {
      this.queue.push(track);
      this.pump();
      this.publish();
    }
  }

  private publish(): void
  {
    const tracks = new Map<string, "prepared" | "preparing">();

    for (const track of this.wanted) {
      if (this.playing.has(track.track)) {
        tracks.set(track.track, "prepared");
      } else if (!this.failed.has(track.request.key) || this.running.has(track.request.key)) {
        tracks.set(track.track, "preparing");
      }
    }

    const done = this.wanted.filter((track) => this.ready.has(track.request.key)).length;

    const opening = this.mode === "off" ? null : this.opening.report(this.wanted, (key) => this.settled(key));

    this.state = { mode: this.mode, tracks, done, total: this.wanted.length, opening };

    for (const listener of this.listeners) {
      listener();
    }
  }

  private settled(key: string): boolean
  {
    return this.ready.has(key) || (this.failed.has(key) && !this.running.has(key));
  }

  private notifyPrepared(): void
  {
    for (const listener of this.preparedListeners) {
      listener();
    }
  }
}
