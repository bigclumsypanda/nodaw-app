import { describe, expect, it, vi } from "vitest";

import { SfxVariantPlanner } from "@/Application/Agents/Models/SfxVariantPlanner";
import { PlaybackSession } from "@/Application/Audio/Models/PlaybackSession";
import { RenderPlanDiffer } from "@/Application/Audio/Models/RenderPlanDiffer";
import { StemMeasurementStore } from "@/Application/Audio/Models/StemMeasurementStore";
import type { PlanDiff } from "@/Application/Audio/Types/PlanDiff";
import type { RenderPlan } from "@/Application/Audio/Types/RenderPlan";
import { ContentCatalog } from "@/Application/Content/Models/ContentCatalog";
import type { AudioDeviceInfo } from "@/Application/Ports/Interfaces/AudioDeviceInfo";
import type { EnginePort } from "@/Application/Ports/Interfaces/EnginePort";
import type { EngineStatus } from "@/Application/Ports/Interfaces/EngineStatus";
import type { EngineTelemetry } from "@/Application/Ports/Interfaces/EngineTelemetry";
import type { BouncedTrack, BounceTrackRequest, RenderAheadPort, RenderAheadUsage, StoredBounce } from "@/Application/Ports/Interfaces/RenderAheadPort";
import { contentPackFixture } from "@test/Fakes/ContentPackFixture";
import { FakeAnalysisPort } from "@test/Fakes/FakeAnalysisPort";
import { stemMetricsFixture } from "@test/Fakes/StemMetricsFixture";
import { EXAMPLE_SCORE } from "@test/ScoreFixtures";

class FakeRenderAhead implements RenderAheadPort
{
  readonly requests: BounceTrackRequest[] = [];
  readonly disk = new Map<string, BouncedTrack>();

  bounceTrack(_job: number, request: BounceTrackRequest): Promise<BouncedTrack>
  {
    const bounced = { path: `@bounced/${request.key}.wav`, frames: request.plan.durationFrames, rendered: request.regions.length, reused: 0, elapsedMs: 1 };

    this.requests.push(request);
    this.disk.set(request.key, bounced);

    return Promise.resolve(bounced);
  }

  storedRenderAhead(keys: readonly string[]): Promise<readonly StoredBounce[]>
  {
    return Promise.resolve(keys.flatMap((key) => {
      const bounced = this.disk.get(key);

      return bounced === undefined ? [] : [{ key, bounced }];
    }));
  }

  cancelBounce(): Promise<void>
  {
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

  pinRenderAhead(): Promise<number>
  {
    return Promise.resolve(0);
  }
}

class FakeEngine implements EnginePort
{
  refuseStems = false;
  readonly calls: string[] = [];
  readonly diffs: PlanDiff[] = [];
  plan: RenderPlan | null = null;
  loop: { start: number; end: number } | null = null;
  positionFrames = 0;
  generation = 0;
  bufferFrames = 0;
  private listeners = new Set<(telemetry: EngineTelemetry) => void>();

  playbackLoadPlan(plan: RenderPlan): Promise<void>
  {
    if (this.refuseStems && JSON.stringify(plan).includes("@bounced/")) {
      return Promise.reject(new Error("cannot prepare plan: prepared track is missing"));
    }

    this.calls.push("load");
    this.plan = plan;
    this.generation += 1;

    return Promise.resolve();
  }

  playbackApplyDiff(diff: PlanDiff): Promise<void>
  {
    this.calls.push("diff");
    this.diffs.push(diff);

    if (diff.kind === "replacePlan") {
      this.plan = diff.plan;
    }

    return Promise.resolve();
  }

  playbackApplyDiffs(diffs: readonly PlanDiff[]): Promise<void>
  {
    if (this.refuseStems && JSON.stringify(diffs).includes("@bounced/")) {
      return Promise.reject(new Error("cannot prepare plan: prepared track is missing"));
    }

    this.calls.push("diffs");

    for (const diff of diffs) {
      this.diffs.push(diff);

      if (diff.kind === "replacePlan") {
        this.plan = diff.plan;
      }
    }

    return Promise.resolve();
  }

  playbackPlay(): Promise<void>
  {
    this.calls.push("play");

    return Promise.resolve();
  }

  playbackPause(): Promise<void>
  {
    this.calls.push("pause");

    return Promise.resolve();
  }

  playbackStop(): Promise<void>
  {
    this.calls.push("stop");

    return Promise.resolve();
  }

  playbackSeek(frame: number): Promise<void>
  {
    this.calls.push(`seek:${frame}`);

    return Promise.resolve();
  }

  playbackPreviewNote(): Promise<void>
  {
    return Promise.resolve();
  }

  playbackSetLoop(range: { start: number; end: number } | null): Promise<void>
  {
    this.calls.push("loop");
    this.loop = range;

    return Promise.resolve();
  }

  playbackSetBuffer(frames: number): Promise<void>
  {
    this.calls.push("buffer");
    this.bufferFrames = frames;

    return Promise.resolve();
  }

  playbackSetQuality(quality: string): Promise<void>
  {
    this.calls.push(`quality:${quality}`);

    return Promise.resolve();
  }

  playbackSetSpectrumTap(tap: { readonly track: number; readonly insert: number } | null): Promise<void>
  {
    this.calls.push(`spectrum:${tap === null ? "none" : `${tap.track}/${tap.insert}`}`);

    return Promise.resolve();
  }

  playbackListDevices(): Promise<readonly AudioDeviceInfo[]>
  {
    return Promise.resolve([{ id: "fake", name: "Fake output", isDefault: true }]);
  }

  playbackSetDevice(deviceId: string | null): Promise<void>
  {
    this.calls.push(`device:${deviceId ?? "default"}`);

    return Promise.resolve();
  }

  registerProjectSamples(): Promise<readonly never[]>
  {
    return Promise.resolve([]);
  }

  releaseProjectSamples(): Promise<void>
  {
    return Promise.resolve();
  }

  playbackStatus(): Promise<EngineStatus>
  {
    return Promise.resolve({
      state: "ready",
      detail: "",
      channel: "fake",
      sampleRate: 48_000,
      bufferFrames: this.bufferFrames,
      playing: false,
      positionFrames: this.positionFrames,
      loopStart: this.loop?.start ?? null,
      loopEnd: this.loop?.end ?? null,
      xruns: 0,
      pendingUpdates: 0,
      hasPlan: this.plan !== null,
      deviceId: null,
      generation: this.generation,
      droppedUpdates: 0,
      leakedReclaims: 0,
    });
  }

  listenForEngineTelemetry(listener: (telemetry: EngineTelemetry) => void): Promise<() => void>
  {
    this.listeners.add(listener);

    listener({ frame: 42, playing: true, xruns: 0, deviceOk: true, callbackMicros: 0, meters: [], rms: [], plugins: [], load: null, trackLoad: [], gainReduction: [], realtime: null, spectrum: null });

    return Promise.resolve(() => this.listeners.delete(listener));
  }
}

describe("PlaybackSession", () => {
  it("exports only once the tracks being prepared play their stems and the mix is measured", async () => {
    const port = new FakeRenderAhead();
    const finish: (() => void)[] = [];
    const prepare = port.bounceTrack.bind(port);

    port.bounceTrack = (job, request) => new Promise((resolve) => finish.push(() => void prepare(job, request).then(resolve)));

    const analysis = new FakeAnalysisPort();

    analysis.stemMetrics = () => stemMetricsFixture(-20);

    const session = new PlaybackSession(new FakeEngine(), { renderAhead: port, stems: new StemMeasurementStore(analysis) });

    session.renderAhead.setMode("always");
    await session.load(EXAMPLE_SCORE, 1);

    let mixed = false;
    const waiting = session.whenMixed().then(() => (mixed = true));

    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(mixed).toBe(false);

    for (let turn = 0; turn < 40 && !mixed; turn += 1) {
      finish.shift()?.();
      await new Promise((resolve) => setTimeout(resolve, 0));
    }

    await waiting;
    expect(session.renderAhead.store.unprepared()).toEqual([]);
    expect(session.exportPlan()?.tracks.filter((track) => track.instrument.kind === "stem")).toHaveLength(4);
    expect(session.automix()?.pending).toEqual([]);
    await session.reset();
  });

  it("loads once and applies in-place diffs for later edits", async () => {
    const engine = new FakeEngine();
    const session = new PlaybackSession(engine);

    expect(await session.load(EXAMPLE_SCORE)).toBe(true);
    expect(engine.calls).toEqual(["load"]);

    expect(await session.load(EXAMPLE_SCORE)).toBe(true);
    expect(engine.calls).toEqual(["load"]);

    const edited = EXAMPLE_SCORE.replace('lead B melody "5 6', 'lead B melody "6 5');

    expect(await session.load(edited)).toBe(true);
    expect(engine.calls.filter((call) => call === "diffs").length).toBe(1);
    expect(engine.diffs[0]?.kind).toBe("setEventsRange");
  });

  it("plays a lower quality while exports keep the full plan", async () => {
    const engine = new FakeEngine();
    const session = new PlaybackSession(engine);
    const roomy = EXAMPLE_SCORE.replace("lead space=0.35", "lead space=0.35 room=0.4");

    await session.load(roomy);
    expect(engine.plan?.buses.some((bus) => bus.id === "fx-room")).toBe(true);

    await session.setQuality("balanced");

    const replaced = engine.diffs.at(-1);

    expect(engine.calls).toContain("quality:balanced");
    expect(replaced?.kind === "replacePlan" ? replaced.plan.buses.some((bus) => bus.id === "fx-room") : true).toBe(false);
    expect(session.exportPlan()?.buses.some((bus) => bus.id === "fx-room")).toBe(true);
  });

  it("recompiles the newest text: a recompile asked before a queued edit never brings the older one back", async () => {
    const engine = new FakeEngine();
    const session = new PlaybackSession(engine);
    const edited = EXAMPLE_SCORE.replace('lead B melody "5 6', 'lead B melody "6 5');

    await session.load(EXAMPLE_SCORE);

    const edit = session.load(edited);
    const first = session.recompile();

    expect(session.recompile()).toBe(first);
    await Promise.all([edit, first]);

    const edits = engine.diffs.length;

    await session.load(edited);
    expect(engine.diffs).toHaveLength(edits);
  });

  it("rebuilds the instruments when a pack it plays is updated in place", async () => {
    const engine = new FakeEngine();
    let catalog = new ContentCatalog([contentPackFixture()]);
    const session = new PlaybackSession(engine, { content: () => catalog });
    const score = 'song tempo=100 key=C:major meter=4/4 seed=1 gen=1\nform A:1\ntrack piano sound=sfz/salamander/grand role=keys\npiano A notes "c4:1/4"';

    await session.load(score);
    catalog = new ContentCatalog([contentPackFixture({ hash: "e".repeat(64) })]);
    await session.load(score);

    expect(engine.calls.filter((call) => call === "load")).toHaveLength(2);
    expect(engine.plan?.dependencies).toEqual([{ id: "salamander", version: "3.0.0", hash: "e".repeat(64) }]);
  });

  it("remixes the plan once its stems are measured without recording an audition step", async () => {
    const engine = new FakeEngine();
    const analysis = new FakeAnalysisPort();

    analysis.stemMetrics = () => stemMetricsFixture(-12, { crestDb: 4 });

    const session = new PlaybackSession(engine, { stems: new StemMeasurementStore(analysis) });
    let remixes = 0;

    session.subscribeRemix(() => {
      remixes += 1;
    });

    await session.load(EXAMPLE_SCORE, 1);

    const provisional = session.currentPlan();
    const swaps = (): number => engine.calls.filter((call) => call === "diffs").length;
    const before = swaps();

    await session.whenMixed();

    expect(remixes).toBe(3);
    expect(swaps() - before).toBe(1);
    expect(session.automix()?.master.state).toBe("measured");
    expect(session.automix()?.pending).toEqual([]);
    expect(session.automix()?.tracks.filter((decision) => decision.state === "measured").length).toBeGreaterThan(0);
    expect(session.currentPlan()?.hash).not.toBe(provisional?.hash);
    expect(engine.plan?.tracks.find((track) => track.id === "pad")?.gainDb).toBe(session.currentPlan()?.tracks.find((track) => track.id === "pad")?.gainDb);
    expect(session.previousPlan()).toBeNull();
  });

  it("swaps prepared tracks in once their stems are ready and plays them live when a stem would not load", async () => {
    vi.useFakeTimers();

    try {
      const engine = new FakeEngine();
      const port = new FakeRenderAhead();
      const session = new PlaybackSession(engine, { renderAhead: port });
      const stems = (): string[] => engine.plan?.tracks.filter((track) => track.instrument.kind === "stem").map((track) => track.id) ?? [];

      session.renderAhead.setMode("always");
      await session.load(EXAMPLE_SCORE, 1);

      expect(stems()).toEqual([]);
      expect(port.requests.length).toBeGreaterThan(0);

      await vi.advanceTimersByTimeAsync(2_000);
      await session.recompile();

      expect(stems().length).toBe(port.requests.length);
      expect(session.renderAhead.store.snapshot().done).toBe(port.requests.length);
      expect(session.previousPlan()).toBeNull();

      engine.refuseStems = true;
      await session.reset();
      await session.load(EXAMPLE_SCORE, 2);

      expect(stems()).toEqual([]);
      expect(engine.plan).not.toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("plays the stems a song left on disk from its first plan when it opens again, and forgets the ones the disk lost", async () => {
    const port = new FakeRenderAhead();
    const earlier = new PlaybackSession(new FakeEngine(), { renderAhead: port });

    earlier.renderAhead.setMode("always");
    await earlier.load(EXAMPLE_SCORE, 1);

    const prepared = port.requests.length;
    const engine = new FakeEngine();
    const session = new PlaybackSession(engine, { renderAhead: port });
    const stems = (): number => engine.plan?.tracks.filter((track) => track.instrument.kind === "stem").length ?? 0;

    session.renderAhead.setMode("always");
    await session.load(EXAMPLE_SCORE, 1);

    expect(prepared).toBeGreaterThan(0);
    expect(stems()).toBe(prepared);
    expect(engine.calls.filter((call) => call === "load")).toHaveLength(1);
    expect(port.requests).toHaveLength(prepared);

    port.disk.delete(port.requests[0]?.key ?? "");
    await session.reset();
    await session.load(EXAMPLE_SCORE, 2);

    expect(stems()).toBe(prepared - 1);
    expect(port.requests).toHaveLength(prepared + 1);
  });

  it("plays a tried sound without measuring it or recording an audition step, then the project again", async () => {
    const engine = new FakeEngine();
    const session = new PlaybackSession(engine);
    const tried = EXAMPLE_SCORE.replace("track pad sound=synth/warm-pad", "track pad sound=synth/glass-pad");

    await session.load(EXAMPLE_SCORE, 1);
    expect(await session.preview(tried)).toBe(true);

    const previewDiffs = engine.diffs.length;

    expect(previewDiffs).toBeGreaterThan(0);
    expect(session.currentPlan()?.tracks.find((track) => track.id === "pad")?.instrument).not.toEqual(undefined);
    expect(await session.auditionToggle()).toBe("none");

    const pad = (): unknown => session.currentPlan()?.tracks.find((track) => track.id === "pad")?.instrument;
    const triedPad = pad();

    await session.load(EXAMPLE_SCORE, 1);
    expect(pad()).toEqual(triedPad);

    await session.preview(null);
    expect(engine.diffs.length).toBeGreaterThan(previewDiffs);
    expect(pad()).not.toEqual(triedPad);
  });

  it("ends a tried sound when the project's text changes", async () => {
    const engine = new FakeEngine();
    const session = new PlaybackSession(engine);
    const edited = EXAMPLE_SCORE.replace("track lead sound=sfz/vcsl/flute role=lead", "track lead sound=sfz/vcsl/flute role=pad");

    await session.load(EXAMPLE_SCORE, 1);
    await session.preview(EXAMPLE_SCORE.replace("track pad sound=synth/warm-pad", "track pad sound=synth/glass-pad"));
    await session.load(edited, 2);

    const reference = new PlaybackSession(new FakeEngine());

    await reference.load(edited, 2);
    expect(session.currentPlan()?.tracks.find((track) => track.id === "pad")?.instrument).toEqual(reference.currentPlan()?.tracks.find((track) => track.id === "pad")?.instrument);
  });

  it("swaps in a graph that is already soloed as the live overlay says", async () => {
    const engine = new FakeEngine();
    const session = new PlaybackSession(engine);

    await session.load(EXAMPLE_SCORE, 1);
    await session.trackMix.set("pad", { solo: true });
    await session.preview(EXAMPLE_SCORE.replace("track lead sound=sfz/vcsl/flute role=lead", "track lead sound=sfz/vcsl/flute role=pad"));

    const swap = engine.diffs.find((diff) => diff.kind === "replacePlan");

    expect(swap?.kind === "replacePlan" && swap.plan.tracks.find((track) => track.id === "pad")?.solo).toBe(true);
  });

  it("uses a graph swap for structural edits", async () => {
    const engine = new FakeEngine();
    const session = new PlaybackSession(engine);

    await session.load(EXAMPLE_SCORE);
    await session.load(EXAMPLE_SCORE.replace("track lead sound=sfz/vcsl/flute role=lead", "track lead sound=sfz/vcsl/flute role=pad"));

    expect(engine.diffs.some((diff) => diff.kind === "replacePlan")).toBe(true);
  });

  it("resolves occurrence-aware loop ranges and clears them", async () => {
    const engine = new FakeEngine();
    const session = new PlaybackSession(engine);

    await session.load(EXAMPLE_SCORE);
    expect(await session.loopSection("A", 2)).toBe(true);
    expect(engine.loop).not.toBeNull();
    expect(engine.loop?.start).toBe(2_504_348);

    await session.clearLoop();
    expect(engine.loop).toBeNull();

    expect(await session.loopSection("ZZ")).toBe(false);
  });

  it("rewinds to the loop's start on stop while looping", async () => {
    const engine = new FakeEngine();
    const session = new PlaybackSession(engine);

    await session.load(EXAMPLE_SCORE);
    await session.stop();
    expect(engine.calls.slice(-1)).toEqual(["stop"]);

    await session.loopSection("A", 2);
    await session.stop();
    expect(engine.calls.slice(-2)).toEqual(["stop", "seek:2504348"]);
  });

  it("forwards transport, buffer and telemetry", async () => {
    const engine = new FakeEngine();
    const session = new PlaybackSession(engine);

    await session.load(EXAMPLE_SCORE);
    await session.play();
    await session.seek(1_000.6);
    await session.pause();
    await session.stop();
    await session.setBufferFrames(512);
    let frame = 0;

    const unsubscribe = await session.subscribeTelemetry((telemetry) => {
      frame = telemetry.frame;
    });

    expect(frame).toBe(42);
    unsubscribe();
    expect(engine.calls).toContain("seek:1001");
    expect(engine.bufferFrames).toBe(512);
  });

  it("previews a standalone SFX plan and restores the canonical one", async () => {
    const engine = new FakeEngine();
    const session = new PlaybackSession(engine);

    await session.load(EXAMPLE_SCORE);

    const canonical = session.currentPlan();
    const planned = SfxVariantPlanner.plans("osc sine level=0.8 | env amp a=0.001 d=0.05 s=0 r=0.04 -> amp", 7, 1);

    if (!planned.ok || planned.plans[0] === undefined) {
      throw new Error("expected one preview plan");
    }

    const preview = planned.plans[0];
    const beforePreview = engine.calls.length;

    await session.previewPlan(preview);

    expect(engine.calls.slice(beforePreview)).toEqual(["load", "seek:0", "play"]);
    expect(engine.plan?.hash).toBe(preview.hash);
    expect(session.currentPlan()?.hash).toBe(canonical?.hash);

    const beforeEnd = engine.calls.length;

    await session.endPreview();

    expect(engine.calls.slice(beforeEnd)).toEqual(["stop", "load"]);
    expect(engine.plan?.hash).toBe(canonical?.hash);
  });

  it("auditions the previous plan and restores the current one", async () => {
    const engine = new FakeEngine();
    const session = new PlaybackSession(engine);

    await session.load(EXAMPLE_SCORE);
    const first = session.currentPlan();
    await session.load(EXAMPLE_SCORE.replace("tempo=92", "tempo=96"));
    const second = session.currentPlan();

    expect(first?.hash).not.toBe(second?.hash);
    expect(session.previousPlan()?.hash).toBe(first?.hash);
    expect(session.audition.state().available).toBe(true);
    expect(await session.auditionToggle()).toBe("previous");
    expect(await session.auditionToggle()).toBe("current");
  });

  it("prefers the pinned baseline and survives a real edit during audition", async () => {
    const engine = new FakeEngine();
    const session = new PlaybackSession(engine);

    await session.load(EXAMPLE_SCORE);
    session.pinBaseline();
    await session.load(EXAMPLE_SCORE.replace("tempo=92", "tempo=96"));

    expect(await session.auditionToggle()).toBe("previous");

    await session.load(EXAMPLE_SCORE.replace("swing=0.12", "swing=0.1"));

    expect(session.currentPlan()?.hash).toBeDefined();
    expect(await session.auditionToggle()).toBe("previous");
    expect(await session.auditionToggle()).toBe("current");
  });

  it("tells the transport what A holds and plays B again when the pin is let go", async () => {
    const engine = new FakeEngine();
    const session = new PlaybackSession(engine);
    const changes = vi.fn();

    session.audition.subscribe(changes);
    await session.load(EXAMPLE_SCORE);
    session.pinBaseline();
    await session.load(EXAMPLE_SCORE.replace("tempo=92", "tempo=96"));
    await session.auditionBefore();

    expect(session.audition.state()).toEqual({ pinned: true, comparing: true, available: true });
    expect(session.exportPlan()?.tempoMap.bpm).toBe(92);

    await session.unpinBaseline();

    expect(session.audition.state()).toEqual({ pinned: false, comparing: false, available: true });
    expect(session.exportPlan()?.tempoMap.bpm).toBe(96);
    expect(changes).toHaveBeenCalled();
  });

  it("plays the before and after sides deterministically", async () => {
    const engine = new FakeEngine();
    const session = new PlaybackSession(engine);

    await session.load(EXAMPLE_SCORE);
    await session.load(EXAMPLE_SCORE.replace("tempo=92", "tempo=96"));

    expect(await session.auditionBefore()).toBe("previous");
    expect(await session.auditionBefore()).toBe("previous");
    expect(await session.auditionAfter()).toBe("current");
    expect(await session.auditionAfter()).toBe("current");
  });

  it("reports none from the before side when there is nothing to compare", async () => {
    const engine = new FakeEngine();
    const session = new PlaybackSession(engine);

    await session.load(EXAMPLE_SCORE);

    expect(await session.auditionBefore()).toBe("none");
    expect(await session.auditionAfter()).toBe("current");
  });

  it("applies a live mute overlay without changing the canonical plan", async () => {
    const engine = new FakeEngine();
    const session = new PlaybackSession(engine);

    await session.load(EXAMPLE_SCORE);
    const hash = session.currentPlan()?.hash;

    await session.trackMix.set("bass", { mute: true });

    const overlay = engine.diffs.at(-1);

    expect(overlay?.kind).toBe("setTrackParams");
    expect(session.trackMix.state("bass").mute).toBe(true);
    expect(session.currentPlan()?.hash).toBe(hash);

    await session.load(EXAMPLE_SCORE.replace("tempo=92", "tempo=96"));

    const reapplied = engine.diffs.filter((diff) => diff.kind === "setTrackParams" && diff.id === "bass");

    expect(reapplied.length).toBeGreaterThanOrEqual(2);
    expect(session.currentPlan()?.hash).not.toBe(hash);
  });

  it("plays a dragged fader or pan in place and puts the planned values back", async () => {
    const engine = new FakeEngine();
    const session = new PlaybackSession(engine);

    await session.load(EXAMPLE_SCORE);

    const planned = session.currentPlan()?.tracks.find((track) => track.id === "bass");
    const hash = session.currentPlan()?.hash;

    await session.trackMix.preview("bass", { levelDeltaDb: -6 });
    expect(engine.diffs.at(-1)).toEqual({ kind: "setTrackParams", id: "bass", gainDb: (planned?.gainDb ?? 0) - 6, pan: planned?.pan, mute: null, solo: null });

    await session.trackMix.preview("bass", { pan: -0.5 });
    expect(engine.diffs.at(-1)).toMatchObject({ gainDb: planned?.gainDb, pan: -0.5 });

    await session.trackMix.preview("bass", null);
    expect(engine.diffs.at(-1)).toMatchObject({ gainDb: planned?.gainDb, pan: planned?.pan });
    expect(session.currentPlan()?.hash).toBe(hash);
  });

  it("exports the full audible plan with a frozen mute/solo overlay, including an active audition", async () => {
    const session = new PlaybackSession(new FakeEngine());

    expect(session.exportPlan()).toBeNull();
    await session.load(EXAMPLE_SCORE);
    const canonical = session.currentPlan();

    await session.loopFrames(100, 200);
    await session.trackMix.set("bass", { mute: true });
    await session.trackMix.set("pad", { solo: true });
    const exported = session.exportPlan();

    expect(exported?.durationFrames).toBe(canonical?.durationFrames);
    expect(exported?.tracks.find((track) => track.id === "bass")?.mute).toBe(true);
    expect(exported?.tracks.find((track) => track.id === "pad")?.solo).toBe(true);
    expect(canonical?.tracks.find((track) => track.id === "bass")?.mute).toBe(false);
    expect(canonical?.tracks.find((track) => track.id === "pad")?.solo).toBe(false);
    await session.trackMix.set("bass", { mute: false });
    expect(exported?.tracks.find((track) => track.id === "bass")?.mute).toBe(true);

    session.pinBaseline();
    await session.load(EXAMPLE_SCORE.replace("tempo=92", "tempo=96"));
    await session.auditionToggle();
    expect(session.exportPlan()?.tempoMap.bpm).toBe(92);
    expect(session.currentPlan()?.tempoMap.bpm).toBe(96);
  });

  it("loops an explicit frame range and rejects an empty one", async () => {
    const engine = new FakeEngine();
    const session = new PlaybackSession(engine);

    await session.load(EXAMPLE_SCORE);

    expect(session.currentPerformed()?.markers.length).toBeGreaterThan(0);
    expect(await session.loopFrames(100, 200)).toBe(true);
    expect(engine.loop).toEqual({ start: 100, end: 200 });
    expect(await session.loopFrames(200, 100)).toBe(false);
    expect(engine.loop).toEqual({ start: 100, end: 200 });
  });

  it("starts at the loop start when the playhead is outside an armed loop", async () => {
    const engine = new FakeEngine();
    const session = new PlaybackSession(engine);

    await session.load(EXAMPLE_SCORE);
    await session.loopFrames(100, 200);

    engine.positionFrames = 0;
    await session.play();
    expect(engine.calls.slice(-2)).toEqual(["seek:100", "play"]);

    engine.positionFrames = 150;
    const insideCalls = engine.calls.length;

    await session.play();
    expect(engine.calls.slice(insideCalls)).toEqual(["play"]);

    engine.positionFrames = 250;
    await session.play();
    expect(engine.calls.slice(-2)).toEqual(["seek:100", "play"]);
  });

  it("auditions a card's own revision pair instead of the latest change pair", async () => {
    const engine = new FakeEngine();
    const session = new PlaybackSession(engine);

    await session.load(EXAMPLE_SCORE, 1);
    const planA = session.currentPlan()!;
    await session.load(EXAMPLE_SCORE.replace("tempo=92", "tempo=96"), 2);
    const planB = session.currentPlan()!;
    await session.load(EXAMPLE_SCORE.replace("tempo=92", "tempo=100"), 3);
    const planC = session.currentPlan()!;

    let from = engine.diffs.length;

    expect(await session.auditionBefore(2)).toBe("previous");
    expect(engine.diffs.slice(from)).toEqual(RenderPlanDiffer.diff(planC, planA));

    from = engine.diffs.length;
    expect(await session.auditionAfter(2)).toBe("current");
    expect(engine.diffs.slice(from)).toEqual(RenderPlanDiffer.diff(planC, planB));

    from = engine.diffs.length;
    expect(await session.auditionBefore(3)).toBe("previous");
    expect(engine.diffs.slice(from)).toEqual(RenderPlanDiffer.diff(planC, planB));
    expect(await session.auditionAfter(3)).toBe("current");
  });

  it("reports none when a card's revision has fallen out of the bounded history", async () => {
    const engine = new FakeEngine();
    const session = new PlaybackSession(engine);

    for (let revision = 1; revision <= 12; revision += 1) {
      await session.load(EXAMPLE_SCORE.replace("tempo=92", `tempo=${92 + revision}`), revision);
    }

    expect(await session.auditionBefore(1)).toBe("none");
    expect(await session.auditionAfter(1)).toBe("none");
    expect(await session.auditionBefore(12)).toBe("previous");
  });

  it("keeps the previous revision's snapshot across a metadata-only reload", async () => {
    const engine = new FakeEngine();
    const session = new PlaybackSession(engine);

    await session.load(EXAMPLE_SCORE, 1);
    const planA = session.currentPlan()!;
    await session.load(EXAMPLE_SCORE, 2);
    await session.load(EXAMPLE_SCORE.replace("tempo=92", "tempo=96"), 3);
    const planB = session.currentPlan()!;
    const from = engine.diffs.length;

    expect(await session.auditionBefore(3)).toBe("previous");
    expect(engine.diffs.slice(from)).toEqual(RenderPlanDiffer.diff(planB, planA));
  });
});
