import { describe, expect, it } from "vitest";

import type { RenderAheadTrack } from "@/Application/Audio/Interfaces/RenderAheadTrack";
import { PlaybackRenderAhead } from "@/Application/Audio/Models/PlaybackRenderAhead";
import { RenderAheadStore } from "@/Application/Audio/Models/RenderAheadStore";
import type { RenderPlan } from "@/Application/Audio/Types/RenderPlan";
import type { StemAnalysisItem } from "@/Application/Ports/Interfaces/AnalysisPort";
import type { BouncedTrack, BounceTrackRequest, RenderAheadPort, RenderAheadUsage, StoredBounce } from "@/Application/Ports/Interfaces/RenderAheadPort";

class PendingPort implements RenderAheadPort
{
  readonly started = new Map<number, { readonly request: BounceTrackRequest; readonly urgent: boolean; resolve(value: BouncedTrack): void; reject(error: Error): void }>();
  readonly cancelled: number[] = [];

  bounceTrack(job: number, request: BounceTrackRequest, urgent = false): Promise<BouncedTrack>
  {
    return new Promise((resolve, reject) => this.started.set(job, { request, urgent, resolve, reject }));
  }

  cancelBounce(job: number): Promise<void>
  {
    this.cancelled.push(job);
    this.started.get(job)?.reject(new Error("cancelled"));

    return Promise.resolve();
  }

  renderAheadUsage(): Promise<RenderAheadUsage>
  {
    return Promise.resolve({ bytes: 0, projectBytes: null });
  }

  clearRenderAhead(): Promise<RenderAheadUsage>
  {
    return Promise.resolve({ bytes: 0, projectBytes: null });
  }

  readonly pinned: (readonly string[])[] = [];

  pinRenderAhead(keys: readonly string[]): Promise<number>
  {
    this.pinned.push(keys);

    return Promise.resolve(0);
  }

  storedRenderAhead(): Promise<readonly StoredBounce[]>
  {
    return Promise.resolve([]);
  }

  finish(job: number): void
  {
    const started = this.started.get(job);

    started?.resolve({ path: `@bounced/${started.request.key}.wav`, frames: 1, rendered: 1, reused: 0, elapsedMs: 1 });
  }
}

const track = (id: string, key: string, weight: number): RenderAheadTrack => ({ track: id, chain: 0, weight, request: { key, plan: {} as RenderPlan, regions: [], preRollFrames: 96_000 } });

describe("RenderAheadStore", () => {
  it("prepares the heaviest track first, stops what a newer plan no longer needs and keeps what is ready", async () => {
    const port = new PendingPort();
    const store = new RenderAheadStore(port);

    store.request({ tracks: [track("pad", "a", 10), track("guitar", "b", 50)], prepared: [] });

    expect([...port.started.values()].map((started) => started.request.key)).toEqual(["b"]);
    expect(store.snapshot().tracks.get("pad")).toBe("preparing");

    port.finish(1);
    await Promise.resolve();
    await Promise.resolve();

    expect(store.find("b")).toBe("@bounced/b.wav");
    expect([...port.started.keys()]).toEqual([1, 2]);

    store.request({ tracks: [track("pad", "c", 10), track("guitar", "b", 50)], prepared: ["guitar"] });
    await Promise.resolve();
    await Promise.resolve();

    expect(port.cancelled).toEqual([2]);
    expect(store.snapshot().tracks.get("guitar")).toBe("prepared");
    expect(store.find("a")).toBeNull();
    expect([...port.started.values()].at(-1)?.request.key).toBe("c");
  });

  it("pins the opened song's files on disk, keeps the other songs' stems it knows and waits for its tracks", async () => {
    const port = new PendingPort();
    const store = new RenderAheadStore(port, 1, 4);

    const sectioned = (id: string, key: string): RenderAheadTrack => ({
      ...track(id, key, 10),
      request: { key, plan: {} as RenderPlan, regions: [{ key: `${key}1`, fromFrame: 0, toFrame: 1 }], preRollFrames: 96_000 },
    });

    store.request({ tracks: [track("pad", "old", 10)], prepared: [] });
    port.finish(1);
    await Promise.resolve();
    await Promise.resolve();

    store.request({ tracks: [], prepared: [] });
    store.beginSong();
    expect(store.snapshot().opening).toEqual({ done: 0, total: 0, preparing: [] });

    store.request({ tracks: [sectioned("guitar", "g"), sectioned("lead", "l")], prepared: [] });

    expect(port.pinned).toEqual([["old"], ["g", "g1", "l", "l1"]]);
    expect([...port.started.values()].slice(1).map((started) => [started.request.key, started.urgent])).toEqual([["g", true], ["l", true]]);
    expect(store.find("old")).toBe("@bounced/old.wav");
    expect(store.snapshot().opening).toEqual({ done: 0, total: 2, preparing: ["guitar", "lead"] });

    store.request({ tracks: [sectioned("guitar", "g"), sectioned("lead", "l")], prepared: [] });
    expect(port.pinned).toHaveLength(2);

    port.finish(2);
    port.finish(3);
    await Promise.resolve();
    await Promise.resolve();

    expect(store.snapshot().opening).toBeNull();

    store.request({ tracks: [sectioned("guitar", "g2")], prepared: [] });
    expect([...port.started.values()].at(-1)).toMatchObject({ request: { key: "g2" }, urgent: false });
    expect(port.pinned.at(-1)).toEqual(["g2", "g21"]);
  });

  it("holds back measuring the tracks the opening waits for until each is prepared, failed or played live", async () => {
    const port = new PendingPort();
    const renderAhead = new PlaybackRenderAhead(port, () => Promise.resolve());
    const store = renderAhead.store;
    let notified = 0;

    const stem = (identity: string, tracks: Record<string, string>): StemAnalysisItem => ({
      key: identity,
      identity,
      plan: { tracks: Object.entries(tracks).map(([id, kind]) => ({ id, instrument: { kind } })) } as unknown as RenderPlan,
      windows: [],
    });

    store.onPrepared(() => (notified += 1));
    renderAhead.reset();
    store.request({ tracks: [track("guitar", "g", 10), track("lead", "l", 5)], prepared: [] });

    expect([store.awaits("guitar"), store.awaits("lead"), store.awaits("pad")]).toEqual([true, true, false]);
    const pending = [stem("guitar", { guitar: "sfizz" }), stem("pad", { pad: "synth" }), stem("#premaster", { pad: "synth", guitar: "sfizz" }), stem("#master", { pad: "synth", guitar: "stem" })];

    expect(renderAhead.measurable(pending).map((item) => item.identity)).toEqual(["pad", "#master"]);

    port.finish(1);
    await Promise.resolve();
    await Promise.resolve();
    port.started.get(2)?.reject(new Error("plugin crashed"));
    await Promise.resolve();
    await Promise.resolve();

    expect([store.awaits("guitar"), store.awaits("lead")]).toEqual([false, false]);
    expect(notified).toBe(2);

    renderAhead.reset();
    store.request({ tracks: [track("guitar", "g3", 10)], prepared: [] });
    store.skipOpening();

    expect(store.awaits("guitar")).toBe(false);
    expect(notified).toBe(3);
  });

  it("forgets a prepared stem a render found pruned, so the next compile plays that track live", async () => {
    const port = new PendingPort();
    const store = new RenderAheadStore(port);

    store.request({ tracks: [track("guitar", "3fa1", 50)], prepared: [] });
    port.finish(1);
    await Promise.resolve();
    await Promise.resolve();

    expect(store.find("3fa1")).toBe("@bounced/3fa1.wav");
    expect(store.forgetMissing("export failed: tracks[3].instrument: plugin crashed")).toBe(false);
    expect(store.forgetMissing("export failed: tracks[3].instrument: prepared track 3fa1 is missing or damaged; it is prepared again")).toBe(true);
    expect(store.find("3fa1")).toBeNull();
  });

  it("keeps the user's Always play live when the track's plugin window closes, and forgets both for another song", () => {
    const store = new RenderAheadStore(new PendingPort());

    store.keepLive("bass", true, "user");
    store.keepLive("bass", true, "editor");
    store.keepLive("bass", false, "editor");

    expect(store.live("bass")).toBe(true);
    expect(store.liveTracks.liveByUser("bass")).toBe(true);

    store.liveTracks.clear();

    expect(store.live("bass")).toBe(false);
  });

  it("prepares a track a render waits for at once and keeps it through playback's next plan", async () => {
    const port = new PendingPort();
    const store = new RenderAheadStore(port, 1, 4);

    store.request({ tracks: [track("pad", "p", 10)], prepared: [] });

    const waiting = store.prepareNow([track("pad", "p", 10)]);

    await Promise.resolve();
    await Promise.resolve();

    expect(port.cancelled).toEqual([1]);
    expect(port.started.get(2)?.urgent).toBe(true);

    store.request({ tracks: [], prepared: [] });
    await Promise.resolve();

    expect(port.cancelled).toEqual([1]);

    port.finish(2);

    await expect(waiting).resolves.toBe(true);
    expect(store.find("p")).toBe("@bounced/p.wav");
  });

  it("holds measuring an edited track while it is prepared, then lets it go", () => {
    const port = new PendingPort();
    const store = new RenderAheadStore(port);

    store.request({ tracks: [track("pad", "p", 10)], prepared: [] });

    expect(store.preparing("pad")).toBe(true);
    expect(store.holdEnds()).toBeGreaterThan(Date.now());

    port.started.get(1)?.reject(new Error("no plugin"));

    return Promise.resolve().then(() => {
      expect(store.preparing("pad")).toBe(false);
      expect(store.holdEnds()).toBeNull();
    });
  });

  it("lets a render go on once a stem it waits for is found ready on disk", async () => {
    const port = new PendingPort();
    const store = new RenderAheadStore(port, 1, 1);
    let done = false;
    const waiting = store.prepareNow([track("a", "a", 1), track("b", "b", 1)]).then(() => (done = true));

    store.adopt("a", { path: "@bounced/a.wav", frames: 1, rendered: 0, reused: 1, elapsedMs: 0 });
    store.request({ tracks: [track("a", "a", 1), track("b", "b", 1)], prepared: ["a"] });
    port.finish([...port.started.keys()][0] ?? 0);
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(done).toBe(true);
    await waiting;
    expect([...port.started.values()].map((started) => started.request.key)).toEqual(["b"]);
  });
});
