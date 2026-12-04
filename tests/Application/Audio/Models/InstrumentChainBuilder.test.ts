import { describe, expect, it } from "vitest";

import { INSTRUMENT_CHAINS } from "@/Application/Audio/Config/InstrumentChainsConfig";
import { InstrumentChainBuilder } from "@/Application/Audio/Models/InstrumentChainBuilder";
import { RenderPlanCompiler } from "@/Application/Audio/Models/RenderPlanCompiler";
import type { InsertPlan } from "@/Application/Audio/Types/InsertPlan";
import { ContentCatalog } from "@/Application/Content/Models/ContentCatalog";
import { ExpansionEngine } from "@/Domain/Music/Expansion/Models/ExpansionEngine";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import { contentPackFixture } from "@test/Fakes/ContentPackFixture";

const GUITAR = new ContentCatalog([contentPackFixture({
  id: "di-guitar",
  instruments: [{
    id: "di-guitar/clean",
    name: "DI guitar",
    path: "clean.sfz",
    roles: ["keys"],
    tags: ["guitar"],
    description: "A dry DI guitar.",
    gainDb: 12,
    defaultChain: "guitar-clean",
    chainGainDb: -1.5,
  }],
})]);

function compile(lines: readonly string[])
{
  const score = ScoreParser.parse({ text: ["song tempo=100 key=E:minor meter=4/4 seed=1 gen=1 feel=off", "form A:1", ...lines, `g A notes "E3:1/1"`].join("\n") });

  return RenderPlanCompiler.compile({ score, performed: ExpansionEngine.expand(score), content: GUITAR, dependencies: [] });
}

function algorithms(inserts: readonly InsertPlan[]): string[]
{
  return inserts.map((insert) => {
    const algorithm = (insert.params as { algorithm?: unknown }).algorithm;

    return typeof algorithm === "string" ? algorithm : insert.kind;
  });
}

describe("InstrumentChainBuilder", () => {
  it("places the sound's own chain before the role chain with its measured level correction", () => {
    const chained = compile(["track g sound=sfz/di-guitar/clean role=keys"]).plan.tracks[0];
    const dry = compile(["track g sound=sfz/di-guitar/clean role=keys chain=none"]).plan.tracks[0];

    expect(algorithms(chained?.inserts ?? []).slice(0, 3)).toEqual(["compressor", "FireAmp", "Cabs2"]);
    expect(algorithms(dry?.inserts ?? [])).not.toContain("FireAmp");
    expect((chained?.gainDb ?? 0) - (dry?.gainDb ?? 0)).toBeCloseTo(-1.5);
  });

  it("plays another chain with that chain's generic correction, on any sound", () => {
    const crunch = compile(["track g sound=sfz/di-guitar/clean role=keys chain=guitar-crunch"]).plan.tracks[0];
    const dry = compile(["track g sound=sfz/di-guitar/clean role=keys chain=none"]).plan.tracks[0];
    const synth = compile(["track g sound=synth/e-piano role=keys chain=epiano"]).plan.tracks[0];

    expect(algorithms(crunch?.inserts ?? [])).toContain("GrindAmp");
    expect((crunch?.gainDb ?? 0) - (dry?.gainDb ?? 0)).toBeCloseTo(INSTRUMENT_CHAINS["guitar-crunch"].makeupDb);
    expect(algorithms(synth?.inserts ?? []).slice(0, 3)).toEqual(["Tube2", "tremolo", "chorus"]);
  });

  it("writes the drive and tone macros onto the bound stages", () => {
    const quiet = compile(["track g sound=sfz/di-guitar/clean role=keys", "macro g.drive = sound.drive range=0..1 default=0"]).plan.tracks[0];
    const loud = compile(["track g sound=sfz/di-guitar/clean role=keys", "macro g.drive = sound.drive range=0..1 default=1"]).plan.tracks[0];
    const gain = (inserts: readonly InsertPlan[] | undefined): unknown => (inserts?.[1]?.params as { values: { gain: number } }).values.gain;

    expect(gain(quiet?.inserts)).toBe(0.15);
    expect(gain(loud?.inserts)).toBe(0.45);
  });

  it("moves a chain stage only from macros aimed at its target, whatever their name", () => {
    const fader = compile(["track g sound=sfz/di-guitar/clean role=keys", "macro g.drive = mix.level range=-24..6 default=6"]).plan.tracks[0];
    const tremolo = compile(["track g sound=synth/e-piano role=keys chain=epiano", "macro g.motion = mix.level range=-24..6 default=6"]).plan.tracks[0];
    const gain = (fader?.inserts[1]?.params as { values: { gain: number } }).values.gain;
    const depth = (tremolo?.inserts[1]?.params as { depth: number }).depth;

    expect(gain).toBe(0.255);
    expect(depth).toBe(0.3);
  });

  it("reaches a chain target from a macro named after another chain control", () => {
    const named = compile(["track g sound=synth/e-piano role=keys chain=epiano", "macro g.drive = sound.motion range=0..1 default=1"]).plan.tracks[0];
    const other = compile(["track g sound=synth/e-piano role=keys chain=epiano", "macro g.x = sound.motion range=0..1 default=1"]).plan.tracks[0];
    const depth = (track: typeof named): unknown => (track?.inserts[1]?.params as { depth: number }).depth;

    expect(depth(named)).toBe(0.75);
    expect(depth(other)).toBe(0.75);
  });

  it("reports an unknown chain and plays without one", () => {
    const compiled = compile(["track g sound=sfz/di-guitar/clean role=keys chain=fuzz-pedal"]);

    expect(algorithms(compiled.plan.tracks[0]?.inserts ?? [])).not.toContain("FireAmp");
    expect(compiled.warnings.map((warning) => warning.reason)).toEqual(["unknown-chain"]);
  });

  it("follows the song tempo in a synced stage and exposes the chain macros with their design values", () => {
    const delay = InstrumentChainBuilder.inserts("guitar-lead", {}, 84).find((insert) => insert.kind === "delay");

    expect((delay?.params as { bpm: number }).bpm).toBe(84);

    expect(InstrumentChainBuilder.macroBindings("epiano")).toEqual({
      drive: { target: "sound.drive", min: 0, max: 1, curve: "linear", default: 0.35 },
      motion: { target: "sound.motion", min: 0, max: 1, curve: "linear", default: 0.4 },
    });
  });
});
