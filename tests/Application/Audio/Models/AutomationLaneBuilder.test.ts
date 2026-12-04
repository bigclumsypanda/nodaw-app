import { describe, expect, it } from "vitest";

import { DRUMS_BUS_ID, FX_BUS_ID } from "@/Application/Audio/Config/AudioPlanConfig";
import { COMPRESSOR_KIND, LOUDNESS_GAIN_KIND } from "@/Application/Audio/Config/DefaultMixChainConfig";
import { FILTER_KIND, GATE_KIND } from "@/Application/Audio/Config/SoundShapingConfig";
import { RenderPlanCompiler } from "@/Application/Audio/Models/RenderPlanCompiler";
import type { RenderPlan } from "@/Application/Audio/Types/RenderPlan";
import { ExpansionEngine } from "@/Domain/Music/Expansion/Models/ExpansionEngine";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";

const BASE = `song tempo=120 key=C:aeolian meter=4/4 seed=1 gen=1
form intro:2 A:4 A:4 B:2 A:2
chords intro: i
chords A: i | bVI
chords B: bVII
track pad sound=synth/warm-pad role=pad
track bass sound=synth/sub-bass role=bass
pad intro,A chord "1 - - -"
bass A line oct=-1 "1 . 1 ."
`;

function compile(extra: string): RenderPlan
{
  const score = ScoreParser.parse({ text: `${BASE}${extra}` });

  expect(score.diagnostics).toEqual([]);

  return RenderPlanCompiler.compile({ score, performed: ExpansionEngine.expand(score), dependencies: [] }).plan;
}

const BAR = 96_000;

describe("AutomationLaneBuilder", () => {
  it("moves a bus's fader and its chain's effect, and the master's lane filter before its loudness gain", () => {
    const plan = compile("fx bus:drums = comp thr=-18\nauto bus:drums.level A -6 -> 0\nauto bus:drums.fx.comp.thr A -30 -> -10\nauto master.filter B 0 -> 1\n");
    const drums = plan.buses.find((bus) => bus.id === DRUMS_BUS_ID)!;
    const lanes = plan.automation.filter((lane) => lane.scope !== undefined);
    const level = lanes.find((lane) => lane.scope === "bus" && lane.target === "gainDb");
    const comp = lanes.find((lane) => lane.scope === "bus" && lane.target !== "gainDb");
    const master = lanes.find((lane) => lane.scope === "master");
    const loudness = plan.master.inserts.findIndex((insert) => insert.kind === LOUDNESS_GAIN_KIND);

    expect(level).toMatchObject({ track: DRUMS_BUS_ID });
    expect(level?.points[0]?.value).toBeCloseTo(drums.gainDb - 6, 5);
    expect(drums.inserts.map((insert) => insert.kind)).toEqual([COMPRESSOR_KIND, COMPRESSOR_KIND]);
    expect(comp?.target).toEqual({ insert: { slot: 1, param: "thresholdDb" } });
    expect(plan.master.inserts[loudness - 1]).toMatchObject({ kind: FILTER_KIND, params: { mode: "lowpass" } });
    expect(master?.target).toEqual({ insert: { slot: loudness - 1, param: "cutoffHz" } });
    expect(master?.points.map((point) => Math.round(point.value))).toEqual([20_000, 150]);
  });

  it("follows a macro by name through its range onto what it moves", () => {
    const plan = compile("macro pad.swell = mix.level range=-12..0 default=-6\nmacro pad.bright = sound.cutoff range=0..1 default=0.5\nauto pad.swell A 0 -> 1\nauto pad.bright intro 0 -> 1\n");
    const pad = plan.tracks.find((track) => track.id === "pad")!;
    const level = plan.automation.find((lane) => lane.track === "pad" && lane.target === "gainDb");
    const cutoff = plan.automation.find((lane) => lane.track === "pad" && lane.target === "filterCutoffHz");

    expect(level?.points[0]?.value).toBeCloseTo(pad.gainDb - 6, 5);
    expect(level?.points[1]?.value).toBeCloseTo(pad.gainDb + 6, 5);
    expect(cutoff?.points[1]?.value).toBeGreaterThan(cutoff?.points[0]?.value ?? Infinity);
    expect(cutoff?.points.every((point) => point.shape === "exp" && point.value > 0)).toBe(true);
  });

  it("adds a level lane to the trimmed fader and places points at bars and beats", () => {
    const plan = compile("auto pad.level intro -12@1 0@2.3\n");
    const pad = plan.tracks.find((track) => track.id === "pad")!;
    const lane = plan.automation.find((candidate) => candidate.track === "pad");

    expect(lane?.target).toBe("gainDb");
    expect(lane?.points.map((point) => point.frame)).toEqual([0, BAR + BAR / 2]);
    expect(lane?.points[0]?.value).toBeCloseTo(pad.gainDb - 12, 5);
    expect(lane?.points[1]?.value).toBeCloseTo(pad.gainDb, 5);
  });

  it("puts a channel filter in for a filter lane and sweeps its cutoff over every occurrence", () => {
    const plan = compile("auto pad.filter A 1 -> 0\n");
    const pad = plan.tracks.find((track) => track.id === "pad")!;
    const slot = pad.inserts.findIndex((insert) => insert.kind === FILTER_KIND);
    const lane = plan.automation.find((candidate) => candidate.track === "pad");

    expect(slot).toBeGreaterThanOrEqual(0);
    expect(lane?.target).toEqual({ insert: { slot, param: "cutoffHz" } });
    expect(lane?.points.slice(0, 4).map((point) => point.frame)).toEqual([2 * BAR, 6 * BAR, 6 * BAR, 10 * BAR]);
    expect(lane?.points[0]?.value).toBeCloseTo(150, 0);
    expect(lane?.points[1]?.value).toBeCloseTo(20_000, 0);
    expect(lane?.points.every((point) => point.shape === "exp")).toBe(true);
  });

  it("lets an occurrence line replace the section line there", () => {
    const plan = compile("auto bass.pan A -1 -> 1\nauto bass.pan A#2 0.5@1\n");
    const lane = plan.automation.find((candidate) => candidate.track === "bass");

    expect(lane?.points.slice(0, 3).map((point) => [point.frame, point.value])).toEqual([[2 * BAR, -1], [6 * BAR, 1], [6 * BAR, 0.5]]);
  });

  it("gives a space lane a send to move and a gate lane a gate", () => {
    const plan = compile("auto bass.space A 0 -> 1\nauto bass.gate intro 1 -> 0\n");
    const bass = plan.tracks.find((track) => track.id === "bass")!;
    const send = bass.sends.findIndex((candidate) => candidate.bus === FX_BUS_ID);
    const targets = plan.automation.filter((lane) => lane.track === "bass").map((lane) => lane.target);

    expect(send).toBeGreaterThanOrEqual(0);
    expect(targets).toContainEqual({ sendDb: { slot: send } });
    expect(targets).toContainEqual({ insert: { slot: bass.inserts.findIndex((insert) => insert.kind === GATE_KIND), param: "amount" } });
  });

  it("compiles the sound-shaping mix values into their inserts", () => {
    const plan = compile("mix pad filter=0.5 lowcut=0.3 crush=0.4 stutter=0.6 stutter.rate=1/8 stutter.mode=repeat\n");
    const kinds = plan.tracks.find((track) => track.id === "pad")!.inserts.map((insert) => insert.kind);
    const stutter = plan.tracks.find((track) => track.id === "pad")!.inserts.find((insert) => insert.kind === "stutter");

    expect(kinds).toEqual(expect.arrayContaining(["bitcrush", "stutter", "filter"]));
    expect(kinds.filter((kind) => kind === "filter")).toHaveLength(2);
    expect(stutter?.params).toMatchObject({ mode: "repeat", rate: "1/8", depth: 0.6, bpm: 120 });
  });

  it("holds a line's last value until its next occurrence starts instead of ramping across the sections between", () => {
    const plan = compile("auto pad.pan A -1 -> 1\n");
    const lane = plan.automation.find((candidate) => candidate.track === "pad");
    const holdIndex = lane?.points.findIndex((point) => point.frame === 12 * BAR && point.value === 1) ?? -1;

    expect(holdIndex).toBeGreaterThan(0);
    expect(lane?.points[holdIndex + 1]).toMatchObject({ frame: 12 * BAR, value: -1 });
  });

  it("draws shape=exp on a dB lane as an accelerating curve, never through the engine's positive-only exponential", () => {
    const plan = compile("auto pad.level intro -24 -> 0 shape=exp\n");
    const lane = plan.automation.find((candidate) => candidate.track === "pad");
    const fader = plan.tracks.find((track) => track.id === "pad")!.gainDb;
    const middle = lane?.points.find((point) => point.frame === BAR);

    expect(lane?.points.every((point) => point.shape === "linear")).toBe(true);
    expect(lane?.points[0]?.value).toBeCloseTo(fader - 24, 5);
    expect((middle?.value ?? 0) - fader).toBeLessThan(-12 - 4);
  });

  it("moves an effect of the track's chain by its slot name or kind", () => {
    const plan = compile("fx pad = eq hp=80 400:0 | comp@glue thr=-18 ratio=3\nauto pad.fx.glue.thr A -30 -> -10\nauto pad.fx.eq.band1.hz B 200 -> 2000\n");
    const pad = plan.tracks.find((track) => track.id === "pad")!;
    const lanes = plan.automation.filter((candidate) => candidate.track === "pad");
    const compressor = pad.inserts.findIndex((insert) => insert.kind === "compressor");
    const eq = pad.inserts.findIndex((insert) => insert.kind === "peq");

    expect(lanes.map((lane) => lane.target)).toEqual([
      { insert: { slot: compressor, param: "thresholdDb" } },
      { insert: { slot: eq, param: { bandHz: { band: 1 } } } },
    ]);

    expect(lanes[0]?.points[0]?.value).toBe(-30);
    expect(lanes[1]?.points.every((point) => point.shape === "exp")).toBe(true);
  });
});
