import { describe, expect, it } from "vitest";

import { RenderPlanCompiler } from "@/Application/Audio/Models/RenderPlanCompiler";
import { RenderPlanDiffer } from "@/Application/Audio/Models/RenderPlanDiffer";
import type { PlanEvent } from "@/Application/Audio/Types/PlanEvent";
import type { RenderPlan } from "@/Application/Audio/Types/RenderPlan";
import { ExpansionEngine } from "@/Domain/Music/Expansion/Models/ExpansionEngine";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import { EXAMPLE_SCORE } from "@test/ScoreFixtures";

function compile(text: string): RenderPlan
{
  const score = ScoreParser.parse({ text });
  const performed = ExpansionEngine.expand(score);

  return RenderPlanCompiler.compile({ score, performed, dependencies: [] }).plan;
}

describe("RenderPlanDiffer", () => {
  it("produces no updates for an unchanged score", () => {
    const plan = compile(EXAMPLE_SCORE);
    const next = compile(EXAMPLE_SCORE);

    expect(RenderPlanDiffer.diff(plan, next)).toEqual([]);
  });

  it("emits in-place diffs for notes and fader moves", () => {
    const plan = compile(EXAMPLE_SCORE);
    const next = compile(EXAMPLE_SCORE);

    next.tracks = next.tracks.map((track) => (track.id === "bass" ? { ...track, gainDb: -2 } : track));
    next.events = [...next.events.slice(0, -1), { ...next.events[next.events.length - 1]!, frame: next.events[next.events.length - 1]!.frame + 48_000 }];

    const diffs = RenderPlanDiffer.diff(plan, next);

    expect(diffs.some((diff) => diff.kind === "setTrackParams" && diff.id === "bass" && diff.gainDb === -2)).toBe(true);
    expect(diffs.some((diff) => diff.kind === "setEventsRange")).toBe(true);
    expect(diffs.every((diff) => diff.kind !== "replacePlan")).toBe(true);

    const range = diffs.find((diff) => diff.kind === "setEventsRange");

    expect(range?.kind === "setEventsRange" ? range.events.length : Infinity).toBeLessThan(64);
  });

  it("falls back to a graph swap for structural changes", () => {
    const plan = compile(EXAMPLE_SCORE);
    const next = compile(EXAMPLE_SCORE);

    next.tracks = next.tracks.map((track) => (track.id === "lead" ? { ...track, instrument: { ...track.instrument, kind: "testNoise" } } : track));

    expect(RenderPlanDiffer.structural(plan, next)).toBe(true);
    expect(RenderPlanDiffer.diff(plan, next)).toEqual([{ kind: "replacePlan", plan: next }]);
  });

  it("changes insert parameters in place and swaps the graph only for another insert kind", () => {
    const plan = compile(EXAMPLE_SCORE);
    const withInsert = { ...plan, master: { ...plan.master, inserts: [{ kind: "hpf", params: { cutoffHz: 30, resonance: 0.7 } }, ...plan.master.inserts] } };
    const moved = { ...withInsert, master: { ...withInsert.master, inserts: [{ kind: "hpf", params: { cutoffHz: 60, resonance: 0.7 } }, ...plan.master.inserts] } };
    const replaced = { ...withInsert, master: { ...withInsert.master, inserts: [{ kind: "eq3", params: {} }, ...plan.master.inserts] } };

    expect(RenderPlanDiffer.diff(withInsert, moved)).toEqual([{ kind: "setInsertParams", updates: [{ scope: "master", owner: "", index: 0, params: { cutoffHz: 60, resonance: 0.7 } }] }]);
    expect(RenderPlanDiffer.structural(withInsert, replaced)).toBe(true);
  });

  it("keeps timeline changes in place instead of swapping the graph", () => {
    const plan = compile(EXAMPLE_SCORE);
    const next = compile(EXAMPLE_SCORE);

    next.durationFrames += 48_000;

    const diffs = RenderPlanDiffer.diff(plan, next);

    expect(diffs).toEqual([{ kind: "setTimeline", durationFrames: next.durationFrames, tempoMap: next.tempoMap }]);
  });

  it("never splits a same-frame event group when computing the patch window", () => {
    const note = (frame: number, pitch: number): PlanEvent => ({
      frame,
      kind: { kind: "noteOn", track: "pad", id: pitch, pitch, velocity: 100, articulation: null, glide: false },
    });

    const previous = [note(0, 60), note(0, 64), note(0, 67), note(48_000, 60)];
    const next = [note(0, 60), note(0, 65), note(0, 67), note(48_000, 60)];
    const window = RenderPlanDiffer.eventWindow(previous, next);

    expect(window).not.toBeNull();
    expect(window?.fromFrame).toBe(0);
    expect(window?.toFrame).toBe(1);
    expect(window?.events).toHaveLength(3);
  });

  it("compares pack articulations by value, so a recompile sends no events", () => {
    const note = (custom: number): PlanEvent => ({
      frame: 0,
      kind: { kind: "noteOn", track: "gtr", id: 1, pitch: 60, velocity: 100, articulation: { custom }, glide: false },
    });

    expect(RenderPlanDiffer.eventWindow([note(2)], [note(2)])).toBeNull();
    expect(RenderPlanDiffer.eventWindow([note(2)], [note(3)])).not.toBeNull();
  });

  it("treats the first plan as a swap", () => {
    const plan = compile(EXAMPLE_SCORE);

    expect(RenderPlanDiffer.diff(null, plan)).toEqual([{ kind: "replacePlan", plan }]);
  });
});
