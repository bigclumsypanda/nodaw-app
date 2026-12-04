import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { RenderAheadTrack } from "@/Application/Audio/Interfaces/RenderAheadTrack";
import { PlaybackPreparation } from "@/Application/Audio/Models/PlaybackPreparation";
import { RenderAheadStore } from "@/Application/Audio/Models/RenderAheadStore";
import type { RenderPlan } from "@/Application/Audio/Types/RenderPlan";
import type { PluginHostEvent } from "@/Application/Ports/Interfaces/PluginHostEvent";
import type { BouncedTrack, RenderAheadPort } from "@/Application/Ports/Interfaces/RenderAheadPort";
import { useProjectOpening } from "@/Views/Hooks/App/useProjectOpening";

function host(): { readonly source: { listen: (listener: (event: PluginHostEvent) => void) => Promise<() => void>; nameOf: (plugin: string) => string }; send: (event: PluginHostEvent) => void }
{
  let heard: (event: PluginHostEvent) => void = () => undefined;

  return {
    source: {
      listen: (listener) => {
        heard = listener;

        return Promise.resolve(() => undefined);
      },
      nameOf: (plugin) => `name of ${plugin}`,
    },
    send: (event) => heard(event),
  };
}

function preparations(): { readonly port: RenderAheadPort; finish: (key: string) => void }
{
  const pending = new Map<string, (bounced: BouncedTrack) => void>();

  return {
    port: {
      bounceTrack: (_job, request) => new Promise((resolve) => pending.set(request.key, resolve)),
      cancelBounce: () => Promise.resolve(),
      renderAheadUsage: () => Promise.resolve({ bytes: 0, projectBytes: null }),
      clearRenderAhead: () => Promise.resolve({ bytes: 0, projectBytes: null }),
      pinRenderAhead: () => Promise.resolve(0),
      storedRenderAhead: () => Promise.resolve([]),
    },
    finish: (key) => pending.get(key)?.({ path: `@bounced/${key}.wav`, frames: 1, rendered: 1, reused: 0, elapsedMs: 1 }),
  };
}

const heavy = (track: string, key: string): RenderAheadTrack => ({ track, chain: 0, weight: 10, request: { key, plan: {} as RenderPlan, regions: [], preRollFrames: 96_000 } });

describe("useProjectOpening", () => {
  it("names the project while its file opens and until its first song is loaded", async () => {
    const preparation = new PlaybackPreparation();
    let finishFile: () => void = () => undefined;
    let finishSong: () => void = () => undefined;

    const { result, rerender } = renderHook(({ project }) => useProjectOpening(project, "Intro", preparation, host().source, new RenderAheadStore(null)), {
      initialProps: { project: null as { id: string; name: string } | null },
    });

    expect(result.current.name).toBeNull();

    let opened: Promise<void> = Promise.resolve();

    act(() => {
      opened = result.current.named("Demo", () => new Promise<void>((resolve) => (finishFile = resolve)));
    });

    expect(result.current).toMatchObject({ name: "Demo", phase: "file" });

    rerender({ project: { id: "p1", name: "Demo project" } });

    let song: Promise<void> = Promise.resolve();

    act(() => {
      song = preparation.track(() => new Promise<void>((resolve) => (finishSong = resolve)));
    });

    await act(async () => {
      finishFile();
      await opened;
    });

    expect(result.current).toMatchObject({ name: "Demo project", phase: "song" });

    await act(async () => {
      finishSong();
      await song;
    });

    expect(result.current.name).toBeNull();

    await act(() => preparation.track(() => Promise.resolve()));
    expect(result.current.name).toBeNull();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("shows a song switch that takes a while with the song's name", async () => {
    vi.useFakeTimers();

    const preparation = new PlaybackPreparation();
    let finish: () => void = () => undefined;
    const { result } = renderHook(() => useProjectOpening(null, "Bridge", preparation, host().source, new RenderAheadStore(null)));
    let load: Promise<void> = Promise.resolve();

    act(() => {
      load = preparation.track(() => new Promise<void>((resolve) => (finish = resolve)));
    });

    act(() => {
      vi.advanceTimersByTime(200);
    });

    expect(result.current.name).toBeNull();

    act(() => {
      vi.advanceTimersByTime(300);
    });

    expect(result.current).toMatchObject({ name: "Bridge", phase: "switch" });

    await act(async () => {
      finish();
      await load;
    });

    expect(result.current.name).toBe("Bridge");

    act(() => {
      vi.advanceTimersByTime(600);
    });

    expect(result.current.name).toBeNull();
  });

  it("counts the song's plugins as the plugin host starts them, the longest starting first", async () => {
    const preparation = new PlaybackPreparation();
    const { source, send } = host();
    let finish: () => void = () => undefined;

    const { result, rerender } = renderHook(({ project }) => useProjectOpening(project, "Intro", preparation, source, new RenderAheadStore(null)), {
      initialProps: { project: null as { id: string; name: string } | null },
    });

    rerender({ project: { id: "p1", name: "Heavy" } });

    await act(async () => {
      await Promise.resolve();
    });

    let load: Promise<void> = Promise.resolve();

    act(() => {
      load = preparation.track(() => new Promise<void>((resolve) => (finish = resolve)));
      preparation.expect([{ node: "track:echo", plugin: "freqecho" }, { node: "track:piano", plugin: "sfizz" }, { node: "track:pad", plugin: "surge" }]);
    });

    act(() => {
      send({ kind: "starting", node: "track:piano", plugin: "sfizz", name: "sfizz", stage: "restoring" });
      send({ kind: "starting", node: "track:pad", plugin: "surge", name: null, stage: "ready" });
    });

    expect(result.current.progress).toMatchObject({ total: 3, ready: 1, starting: [{ name: "sfizz", stage: "restoring" }, { name: "name of freqecho", stage: "waiting" }] });

    await act(async () => {
      finish();
      await load;
    });
  });

  it("keeps a switched song closed until its heavy tracks are prepared, unless the user plays them live", async () => {
    const preparation = new PlaybackPreparation();
    const { port, finish } = preparations();
    const store = new RenderAheadStore(port, 2);
    const project = { id: "p-prepare", name: "Album" };
    const { result } = renderHook(() => useProjectOpening(project, "Faint", preparation, host().source, store));

    await act(() => preparation.track(() => Promise.resolve()));

    act(() => {
      store.beginSong();
    });

    expect(result.current).toMatchObject({ name: "Faint", phase: "switch", tracks: { done: 0, total: 0 } });

    act(() => {
      store.request({ tracks: [heavy("guitar", "a"), heavy("lead", "b")], prepared: [] });
    });

    expect(result.current.tracks).toEqual({ done: 0, total: 2, preparing: ["guitar", "lead"] });

    await act(async () => {
      finish("a");
      await Promise.resolve();
    });

    expect(result.current).toMatchObject({ name: "Faint", tracks: { done: 1, total: 2, preparing: ["lead"] } });

    act(() => {
      result.current.skip();
    });

    expect(result.current.name).toBeNull();
  });
});
