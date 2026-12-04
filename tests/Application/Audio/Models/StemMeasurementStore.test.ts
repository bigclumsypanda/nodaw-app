import { describe, expect, it } from "vitest";

import { RenderPlanCompiler } from "@/Application/Audio/Models/RenderPlanCompiler";
import { StemMeasurementStore } from "@/Application/Audio/Models/StemMeasurementStore";
import type { StemAnalysisItem } from "@/Application/Ports/Interfaces/AnalysisPort";
import { ExpansionEngine } from "@/Domain/Music/Expansion/Models/ExpansionEngine";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import { FakeAnalysisPort } from "@test/Fakes/FakeAnalysisPort";
import { stemMetricsFixture } from "@test/Fakes/StemMetricsFixture";

function stem(key: string, track: string): StemAnalysisItem
{
  const score = ScoreParser.parse({ text: `song tempo=120 key=C:major meter=4/4 seed=1 gen=1\nform A:1\ntrack ${track} sound=synth/saw-lead role=lead\n` });
  const plan = RenderPlanCompiler.compile({ score, performed: ExpansionEngine.expand(score), dependencies: [] }).plan;

  return { key, identity: track, plan, windows: [{ fromFrame: 0, toFrame: 48_000 }] };
}

describe("StemMeasurementStore", () => {
  it("measures a stem once even when two callers ask at the same time", async () => {
    const analysis = new FakeAnalysisPort();

    analysis.stemMetrics = () => stemMetricsFixture(-20);

    const store = new StemMeasurementStore(analysis);
    const [first, second] = await Promise.all([store.measure([stem("a", "lead")]), store.measure([stem("a", "lead")])]);

    expect([first, second]).toEqual([true, true]);
    expect(analysis.stemRequests).toHaveLength(1);
    expect(store.find("a", "lead")).toMatchObject({ fresh: true, metrics: { integratedLufs: -20 } });
    expect(await store.measure([stem("a", "lead")])).toBe(true);
    expect(analysis.stemRequests).toHaveLength(1);
  });

  it("measures a stem again after a prepared track it plays was being prepared again (telling who forgets that stem), but not after a lasting failure", async () => {
    const analysis = new FakeAnalysisPort();
    let pruned = true;

    analysis.stemMetrics = () => stemMetricsFixture(-17);

    analysis.stemError = (item) => {
      if (item.key === "lasting") {
        return "plugin crashed";
      }

      return pruned ? "prepared track 3fa1 is missing or damaged; it is prepared again" : null;
    };

    const store = new StemMeasurementStore(analysis);
    const transient: string[] = [];

    store.onTransientFailure((reason) => transient.push(reason));

    expect(await store.measure([stem("master", "#premaster"), stem("lasting", "lead")])).toBe(false);
    expect(store.failure("master")).toBeNull();
    expect(transient).toEqual(["prepared track 3fa1 is missing or damaged; it is prepared again"]);
    expect(store.failure("lasting")).toBe("plugin crashed");

    pruned = false;

    expect(await store.measure([stem("master", "#premaster"), stem("lasting", "lead")])).toBe(true);
    expect(store.find("master", "#premaster")).toMatchObject({ fresh: true, metrics: { integratedLufs: -17 } });
    expect(analysis.stemRequests.map((batch) => batch.map((item) => item.key))).toEqual([["master", "lasting"], ["master"]]);
  });

  it("takes a stem an earlier session measured from the native cache without rendering it", async () => {
    const analysis = new FakeAnalysisPort();

    analysis.kept.set("a", { key: "a", metrics: stemMetricsFixture(-16), window: null, error: null });

    const store = new StemMeasurementStore(analysis);

    expect(await store.measure([stem("a", "lead")], "playback")).toBe(true);
    expect(analysis.stemRequests).toHaveLength(0);
    expect(store.find("a", "lead")).toMatchObject({ fresh: true, metrics: { integratedLufs: -16 } });
  });

  it("plays a track's previous measurement while its edited stem is unmeasured", async () => {
    const analysis = new FakeAnalysisPort();

    analysis.stemMetrics = () => stemMetricsFixture(-18);

    const store = new StemMeasurementStore(analysis);

    await store.measure([stem("before-edit", "lead")]);

    expect(store.find("after-edit", "lead")).toMatchObject({ fresh: false, metrics: { integratedLufs: -18 } });
    expect(store.find("after-edit", "pad")).toBeNull();

    store.forgetTracks();
    expect(store.find("after-edit", "lead")).toBeNull();
  });

  it("remembers a failure instead of asking again (dev:web plays the static chain)", async () => {
    const analysis = new FakeAnalysisPort();
    const store = new StemMeasurementStore(analysis);

    expect(await store.measure([stem("a", "lead")])).toBe(false);
    expect(store.failure("a")).toBe("no stem analysis");
    expect(await store.measure([stem("a", "lead")])).toBe(false);
    expect(analysis.stemRequests).toHaveLength(1);
  });

  it("runs one native batch at a time and drops a channel's queued batches when a newer one arrives", async () => {
    const analysis = new FakeAnalysisPort();
    const asked: string[] = [];
    const answers: (() => void)[] = [];
    let running = 0;
    let most = 0;

    analysis.analyzeStems = (stems) => {
      running += 1;
      most = Math.max(most, running);
      asked.push(...stems.map((item) => item.key));

      return new Promise((resolve) => {
        answers.push(() => {
          running -= 1;
          resolve(stems.map((item) => ({ key: item.key, metrics: stemMetricsFixture(-20), window: null, error: null })));
        });
      });
    };

    const store = new StemMeasurementStore(analysis);
    const first = store.measure([stem("a", "lead")], "playback");

    await new Promise((resolve) => setTimeout(resolve, 0));

    const stale = store.measure([stem("b", "lead")], "playback");
    const latest = store.measure([stem("c", "lead")], "playback");

    answers.shift()?.();
    expect(await stale).toBe(false);
    await new Promise((resolve) => setTimeout(resolve, 0));
    answers.shift()?.();

    expect([await first, await latest]).toEqual([true, true]);
    expect(asked).toEqual(["a", "c"]);
    expect(most).toBe(1);
  });

  it("cancels a channel's running batch that measures none of the asked stems, and asks for its canceled stems again", async () => {
    const analysis = new FakeAnalysisPort();
    const answers: ((cancelled: boolean) => void)[] = [];

    analysis.analyzeStems = (stems) =>
      new Promise((resolve) => {
        answers.push((cancelled) =>
          resolve(stems.map((item) => ({ key: item.key, metrics: cancelled ? null : stemMetricsFixture(-20), window: null, error: cancelled ? "cancelled" : null, cancelled })))
        );
      });

    const store = new StemMeasurementStore(analysis);
    const previousSong = store.measure([stem("old", "lead")], "playback");

    await new Promise((resolve) => setTimeout(resolve, 0));

    void store.measure([stem("old", "lead")], "playback");
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(analysis.cancelledChannels).toEqual([]);

    const nextSong = store.measure([stem("new", "pad")], "playback");

    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(analysis.cancelledChannels).toEqual(["playback"]);
    answers.shift()?.(true);
    expect(await previousSong).toBe(false);
    expect(store.failure("old")).toBeNull();

    await new Promise((resolve) => setTimeout(resolve, 0));
    answers.shift()?.(false);
    expect(await nextSong).toBe(true);
  });

  it("measures what listen waited for when playback dropped that batch for its newer one", async () => {
    const analysis = new FakeAnalysisPort();
    const asked: string[] = [];
    const answers: (() => void)[] = [];

    analysis.analyzeStems = (stems) => {
      asked.push(...stems.map((item) => item.key));

      return new Promise((resolve) => answers.push(() => resolve(stems.map((item) => ({ key: item.key, metrics: stemMetricsFixture(-20), window: null, error: null })))));
    };

    const store = new StemMeasurementStore(analysis);
    const running = store.measure([stem("a", "lead")], "playback");

    await new Promise((resolve) => setTimeout(resolve, 0));

    void store.measure([stem("b", "pad")], "playback");

    const listen = store.measure([stem("b", "pad")]);

    void store.measure([stem("c", "bass")], "playback");

    for (let turn = 0; turn < 4; turn += 1) {
      answers.shift()?.();
      await new Promise((resolve) => setTimeout(resolve, 0));
    }

    expect([await running, await listen]).toEqual([true, true]);
    expect(asked).toEqual(["a", "c", "b"]);
  });

  it("lets a listen that waited for a dropped batch join the batch another listen queued again", async () => {
    const analysis = new FakeAnalysisPort();
    const answers: (() => void)[] = [];

    analysis.analyzeStems = (stems) => new Promise((resolve) => answers.push(() => resolve(stems.map((item) => ({ key: item.key, metrics: stemMetricsFixture(-20), window: null, error: null })))));

    const store = new StemMeasurementStore(analysis);
    const tick = (): Promise<unknown> => new Promise((resolve) => setTimeout(resolve, 0));
    const running = store.measure([stem("gate", "lead")]);

    await tick();
    void store.measure([stem("b", "pad")], "playback");
    await tick();

    const first = store.measure([stem("b", "pad")]);

    await tick();
    void store.measure([stem("c", "bass")], "playback");
    await tick();

    const second = store.measure([stem("b", "pad")]);

    for (let turn = 0; turn < 4; turn += 1) {
      answers.shift()?.();
      await tick();
    }

    expect(await Promise.all([running, first, second])).toEqual([true, true, true]);
    expect(store.find("b", "pad")).not.toBeNull();
  });

  it("never lets an answer from the previous project become a fallback", async () => {
    const analysis = new FakeAnalysisPort();
    let answer: () => void = () => undefined;

    analysis.analyzeStems = (stems) =>
      new Promise((resolve) => {
        answer = () => resolve(stems.map((item) => ({ key: item.key, metrics: stemMetricsFixture(-20), window: null, error: null })));
      });

    const store = new StemMeasurementStore(analysis);
    const pending = store.measure([stem("old", "lead")]);

    await new Promise((resolve) => setTimeout(resolve, 0));
    store.forgetTracks();
    answer();
    await pending;

    expect(store.find("new", "lead")).toBeNull();
    expect(store.find("old", "lead")?.fresh).toBe(true);
  });
});
