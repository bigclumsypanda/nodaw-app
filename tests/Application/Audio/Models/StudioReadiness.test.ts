import { afterEach, describe, expect, it, vi } from "vitest";

import type { RenderAheadOpeningReport } from "@/Application/Audio/Interfaces/RenderAheadOpeningReport";
import type { RenderAheadSnapshot } from "@/Application/Audio/Interfaces/RenderAheadSnapshot";
import { PlaybackPreparation } from "@/Application/Audio/Models/PlaybackPreparation";
import { StudioReadiness } from "@/Application/Audio/Models/StudioReadiness";

class FakeTracks
{
  opening: RenderAheadOpeningReport | null = null;
  skipped = 0;
  private readonly listeners = new Set<() => void>();

  snapshot(): RenderAheadSnapshot
  {
    return { mode: "auto", tracks: new Map(), done: 0, total: 0, opening: this.opening };
  }

  subscribe(listener: () => void): () => void
  {
    this.listeners.add(listener);

    return () => this.listeners.delete(listener);
  }

  skipOpening(): void
  {
    this.skipped += 1;
  }

  set(opening: RenderAheadOpeningReport | null): void
  {
    this.opening = opening;

    for (const listener of this.listeners) {
      listener();
    }
  }
}

const SONG = StudioReadiness.songKey("p-studio", "s2");

describe("StudioReadiness", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("follows a song from its load through its plugins and opening tracks to ready", async () => {
    const preparation = new PlaybackPreparation();
    const tracks = new FakeTracks();
    const studio = new StudioReadiness(preparation, tracks);

    expect(studio.state(null).phase).toBe("ready");
    expect(studio.state(SONG).phase).toBe("song");

    studio.loading(SONG);
    let finish = (): void => undefined;
    const load = preparation.track(() => new Promise<void>((resolve) => (finish = resolve)));

    preparation.expect([{ node: "track:lead", plugin: "vst3.sampler" }]);
    studio.loaded(SONG);
    expect(studio.state(SONG)).toEqual({ phase: "plugins", done: 0, total: 1 });

    const ready = studio.whenReady(() => SONG, 60_000);

    tracks.set({ done: 1, total: 3, preparing: ["bass", "keys"] });
    finish();
    await load;
    expect(studio.state(SONG)).toEqual({ phase: "tracks", done: 1, total: 3 });

    tracks.set(null);
    await expect(ready).resolves.toEqual({ phase: "ready", done: 0, total: 0 });
  });

  it("gives up waiting after the timeout with the state it is in", async () => {
    vi.useFakeTimers();
    const studio = new StudioReadiness(new PlaybackPreparation(), new FakeTracks());
    const waiting = studio.whenReady(() => SONG, 20_000);

    await vi.advanceTimersByTimeAsync(20_000);

    await expect(waiting).resolves.toMatchObject({ phase: "song" });
  });
});
