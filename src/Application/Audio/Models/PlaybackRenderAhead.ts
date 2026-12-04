import type { StemAnalysisItem } from "@/Application/Ports/Interfaces/AnalysisPort";
import type { RenderAheadPort } from "@/Application/Ports/Interfaces/RenderAheadPort";

import { RENDER_AHEAD_SWAP_DELAY_MS, RENDER_AHEAD_URGENT_WORKERS } from "../Config/RenderAheadConfig";
import type { PlaybackCompilation } from "../Interfaces/PlaybackCompilation";
import type { RenderAheadReport } from "../Interfaces/RenderAheadReport";
import type { RenderAheadLiveReason } from "../Types/RenderAheadLiveReason";
import type { RenderAheadMode } from "../Types/RenderAheadMode";
import type { RenderPlan } from "../Types/RenderPlan";
import { RenderAheadRecall } from "./RenderAheadRecall";
import { RenderAheadStore } from "./RenderAheadStore";

export class PlaybackRenderAhead
{
  readonly store: RenderAheadStore;
  private readonly recall: RenderAheadRecall;
  private readonly recompile: () => Promise<void>;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private holdTimer: ReturnType<typeof setTimeout> | null = null;
  private holdEnd = 0;

  constructor(port: RenderAheadPort | null, recompile: () => Promise<void>, project: () => string | null = () => null)
  {
    const cores = globalThis.navigator?.hardwareConcurrency ?? 4;

    this.store = new RenderAheadStore(port, Math.min(3, Math.max(1, Math.floor(cores / 4))), Math.min(RENDER_AHEAD_URGENT_WORKERS, Math.max(1, cores - 2)), project);
    this.recall = new RenderAheadRecall(port, project);
    this.recompile = recompile;
    this.store.onPrepared(() => this.schedule());
  }

  async compiled(compile: () => PlaybackCompilation | null): Promise<PlaybackCompilation | null>
  {
    const first = compile();

    return first !== null && (await this.recall.recall(first.renderAhead.tracks, this.store)) ? compile() : first;
  }

  request(report: RenderAheadReport): void
  {
    this.store.request(report);
  }

  setMode(mode: RenderAheadMode): void
  {
    this.store.setMode(mode);
  }

  keepLive(track: string, live: boolean): Promise<void>
  {
    return this.keep(track, live, "editor");
  }

  keepLiveByUser(track: string, live: boolean): Promise<void>
  {
    return this.keep(track, live, "user");
  }

  keepLiveForClip(track: string | null): Promise<void>
  {
    const previous = this.store.liveTracks.tracks("clip");

    if (previous.length === (track === null ? 0 : 1) && (track === null || previous[0] === track)) {
      return Promise.resolve();
    }

    for (const other of previous) {
      this.store.keepLive(other, false, "clip");
    }

    if (track !== null) {
      this.store.keepLive(track, true, "clip");
    }

    this.cancelTimer();

    return this.recompile();
  }

  measurable(pending: readonly StemAnalysisItem[]): StemAnalysisItem[]
  {
    const held = (id: string): boolean => this.store.awaits(id) || this.store.preparing(id);
    const measurable = pending.filter((item) => !item.plan.tracks.some((track) => track.instrument.kind !== "stem" && held(track.id)));

    if (measurable.length < pending.length) {
      this.recompileAt(this.store.holdEnds());
    }

    return measurable;
  }

  static stems(plan: RenderPlan): string[]
  {
    return plan.tracks.flatMap((track) => {
      const path = (track.instrument.params as { path?: unknown } | null)?.path;

      return track.instrument.kind === "stem" && typeof path === "string" && path.startsWith("@bounced/") ? [path] : [];
    });
  }

  reset(): void
  {
    this.cancelTimer();
    this.cancelHold();
    this.recall.reset();
    this.store.liveTracks.clear();
    this.store.request({ tracks: [], prepared: [] });
    this.store.beginSong();
  }

  private keep(track: string, live: boolean, reason: RenderAheadLiveReason): Promise<void>
  {
    this.store.keepLive(track, live, reason);
    this.cancelTimer();

    return this.recompile();
  }

  private recompileAt(end: number | null): void
  {
    if (end === null || (this.holdTimer !== null && this.holdEnd <= end)) {
      return;
    }

    this.cancelHold();
    this.holdEnd = end;

    this.holdTimer = setTimeout(() => {
      this.holdTimer = null;
      void this.recompile();
    }, Math.max(0, end - Date.now()) + 50);
  }

  private cancelHold(): void
  {
    if (this.holdTimer !== null) {
      clearTimeout(this.holdTimer);
      this.holdTimer = null;
    }
  }

  private schedule(): void
  {
    this.cancelTimer();

    this.timer = setTimeout(() => {
      this.timer = null;
      void this.recompile();
    }, RENDER_AHEAD_SWAP_DELAY_MS);
  }

  private cancelTimer(): void
  {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }
}
