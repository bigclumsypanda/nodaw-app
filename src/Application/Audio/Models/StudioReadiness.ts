import { STUDIO_READY } from "../Config/StudioReadinessDefaults";
import type { StudioState } from "../Interfaces/StudioState";
import type { PlaybackPreparation } from "./PlaybackPreparation";
import type { RenderAheadStore } from "./RenderAheadStore";

export class StudioReadiness
{
  private readonly preparation: PlaybackPreparation;
  private readonly tracks: Pick<RenderAheadStore, "snapshot" | "subscribe" | "skipOpening">;
  private song: { readonly key: string | null; readonly loaded: boolean } = { key: null, loaded: false };
  private readonly listeners = new Set<() => void>();

  constructor(preparation: PlaybackPreparation, tracks: Pick<RenderAheadStore, "snapshot" | "subscribe" | "skipOpening">)
  {
    this.preparation = preparation;
    this.tracks = tracks;
  }

  static songKey(projectId: string, songId: string): string
  {
    return `${projectId}/${songId}`;
  }

  loading(key: string): void
  {
    if (this.song.key !== key) {
      this.song = { key, loaded: false };
      this.notify();
    }
  }

  loaded(key: string): void
  {
    if (this.song.key === key && !this.song.loaded) {
      this.song = { key, loaded: true };
      this.notify();
    }
  }

  state(expected: string | null): StudioState
  {
    if (expected === null) {
      return STUDIO_READY;
    }

    if (this.song.key !== expected || !this.song.loaded) {
      return { phase: "song", done: 0, total: 0 };
    }

    const preparation = this.preparation.state();

    if (preparation.active > 0 && preparation.plugins.some((plugin) => plugin.stage !== "ready")) {
      return { phase: "plugins", done: preparation.plugins.filter((plugin) => plugin.stage === "ready").length, total: preparation.plugins.length };
    }

    const opening = this.tracks.snapshot().opening;

    if (opening !== null && opening.total > 0) {
      return { phase: "tracks", done: opening.done, total: opening.total };
    }

    return STUDIO_READY;
  }

  whenReady(expected: () => string | null, timeoutMs: number, signal?: AbortSignal): Promise<StudioState>
  {
    const current = this.state(expected());

    if (current.phase === "ready" || timeoutMs <= 0 || signal?.aborted === true) {
      return Promise.resolve(current);
    }

    return new Promise((resolve) => {
      const finish = (): void => {
        clearTimeout(timer);
        unsubscribe();
        signal?.removeEventListener("abort", finish);
        resolve(this.state(expected()));
      };

      const check = (): void => {
        if (this.state(expected()).phase === "ready") {
          finish();
        }
      };

      const timer = setTimeout(finish, timeoutMs);
      const unsubscribe = this.subscribe(check);

      signal?.addEventListener("abort", finish, { once: true });
    });
  }

  playLive(): void
  {
    this.tracks.skipOpening();
  }

  subscribe(listener: () => void): () => void
  {
    this.listeners.add(listener);
    const preparation = this.preparation.subscribe(listener);
    const tracks = this.tracks.subscribe(listener);

    return () => {
      this.listeners.delete(listener);
      preparation();
      tracks();
    };
  }

  private notify(): void
  {
    for (const listener of this.listeners) {
      listener();
    }
  }
}
