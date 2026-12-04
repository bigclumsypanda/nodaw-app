import { describe, expect, it } from "vitest";

import { LIMITER_ALLOWANCE_DB, TONE_MAX_DB } from "@/Application/Audio/Config/AutoMasterConfig";
import { AUTOMIX_PROFILES, THIRD_OCTAVE_HZ } from "@/Application/Audio/Config/AutoMixConfig";
import { TONAL_TARGETS } from "@/Application/Audio/Config/TonalTargetsData";
import type { RenderPlanCompilation } from "@/Application/Audio/Interfaces/RenderPlanCompilation";
import type { StemMeasurementLookup } from "@/Application/Audio/Interfaces/StemMeasurementLookup";
import { RenderPlanCompiler } from "@/Application/Audio/Models/RenderPlanCompiler";
import type { StemMetrics } from "@/Application/Audio/Types/StemMetrics";
import { ExpansionEngine } from "@/Domain/Music/Expansion/Models/ExpansionEngine";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import { stemMetricsFixture } from "@test/Fakes/StemMetricsFixture";

const SONG = `song tempo=120 key=C:major meter=4/4 seed=1 gen=1
form A:4
chords A: C | F | G | C
track lead sound=synth/saw-lead role=lead
lead A notes "c5:1/4 e5:1/4 g5:1/4 c6:1/4"
`;

const POP = TONAL_TARGETS["pop"]!;

function mix(dbPerOctave: number, lufs = -20): StemMetrics
{
  return { ...stemMetricsFixture(lufs), bandsDb: POP.bandsDb.map((band, index) => lufs + band + dbPerOctave * Math.log2((THIRD_OCTAVE_HZ[index] ?? 1_000) / 1_000)) };
}

function lookup(premaster: StemMetrics | null, master: StemMetrics | null): StemMeasurementLookup
{
  const metrics = (identity: string): StemMetrics | null => {
    if (identity === "#premaster") {
      return premaster;
    }

    return identity === "#master" ? master : stemMetricsFixture(-20);
  };

  return {
    find: (_key, identity) => {
      const found = metrics(identity);

      return found === null ? null : { metrics: found, fresh: true };
    },
    failure: () => null,
  };
}

function compile(text: string, stems: StemMeasurementLookup): RenderPlanCompilation
{
  const score = ScoreParser.parse({ text });

  return RenderPlanCompiler.compile({ score, performed: ExpansionEngine.expand(score), dependencies: [], stems });
}

describe("AutoMaster", () => {
  it("has a tonal curve of its own for every mix profile, derived from eight or more recordings", () => {
    for (const profile of Object.keys(AUTOMIX_PROFILES)) {
      expect(TONAL_TARGETS[profile]?.tracks, profile).toBeGreaterThanOrEqual(8);
    }
  });

  it("brightens a dull mix and darkens a bright one toward the profile, never past the bound", () => {
    const dull = compile(`${SONG}master profile=pop\n`, lookup(mix(-4), null)).automix.master;
    const bright = compile(`${SONG}master profile=pop\n`, lookup(mix(4), null)).automix.master;
    const gain = (bands: typeof dull.bands, shape: string): number => bands.find((band) => band.shape === shape)?.gainDb ?? 0;

    expect(gain(dull.bands, "highShelf")).toBeGreaterThan(0);
    expect(gain(dull.bands, "lowShelf")).toBeLessThan(0);
    expect(gain(bright.bands, "highShelf")).toBeLessThan(0);
    expect([...dull.bands, ...bright.bands].every((band) => Math.abs(band.gainDb) <= TONE_MAX_DB)).toBe(true);
  });

  it("leaves a mix on its target curve alone", () => {
    expect(compile(`${SONG}master profile=pop\n`, lookup(mix(0), null)).automix.master.bands).toEqual([]);
  });

  it("asks for the mix through the glue next and sets the loudness gain from it", () => {
    const first = compile(SONG, lookup(mix(0), null));
    const second = compile(SONG, lookup(mix(0), stemMetricsFixture(-20)));

    expect(first.automix.pending.map((item) => item.identity)).toEqual(["#master"]);
    expect(second.automix.master.loudness).toMatchObject({ source: "measured", gainDb: -14 + 20 + LIMITER_ALLOWANCE_DB, measuredLufs: -20 });
    expect(second.automix.master.state).toBe("measured");
  });

  it("keeps the static chain with tone=off and an explicit loudness always wins", () => {
    const off = compile(`${SONG}master tone=off\n`, lookup(mix(6), stemMetricsFixture(-30)));
    const explicit = compile(`${SONG}master loudness=-2\n`, lookup(mix(0), stemMetricsFixture(-30)));

    expect(off.automix.master).toMatchObject({ state: "off", bands: [], loudness: { source: "preset" } });
    expect(off.plan.master.inserts[0]?.kind).toBe("eq3");
    expect(explicit.automix.master.loudness).toMatchObject({ source: "explicit", gainDb: -2 });
  });

  it("matches a reference recording instead of the profile curve", () => {
    const bands = POP.bandsDb.map((band, index) => band - 4 * Math.log2((THIRD_OCTAVE_HZ[index] ?? 1_000) / 1_000));
    const text = `${SONG}reference dark lufs=-10 lra=5 crest=8 width=0.3 bands=${bands.map((band) => Math.max(-80, Math.round(band * 10) / 10)).join(",")}\nmaster reference=dark\n`;
    const master = compile(text, lookup(mix(0), stemMetricsFixture(-20))).automix.master;

    expect(master.reference).toBe("dark");
    expect(master.bands.find((band) => band.shape === "highShelf")?.gainDb).toBeLessThan(0);
    expect(master.loudness.targetLufs).toBe(-10);
  });

  it("levels a sound-effect set without shaping it toward a music curve", () => {
    const sfx = SONG.replace("role=lead", "role=fx");
    const master = compile(sfx, lookup(mix(6), stemMetricsFixture(-20))).automix.master;

    expect(master.bands).toEqual([]);
    expect(master.loudness.source).toBe("measured");
  });

  it("tightens the glue toward a denser reference, by crest factor or loudness range", () => {
    const bands = POP.bandsDb.map((band) => Math.max(-80, Math.round(band * 10) / 10)).join(",");
    const text = `${SONG}reference dense lufs=-9 lra=3 crest=12 width=0.2 bands=${bands}\nmaster reference=dense\n`;
    const loose = compile(text, lookup({ ...mix(0), loudnessRangeLu: 9 }, stemMetricsFixture(-20)));
    const glue = loose.plan.master.inserts.find((insert) => insert.kind === "compressor")?.params as { thresholdDb: number } | undefined;

    expect(glue?.thresholdDb).toBe(-9 - 6);
  });

  it("keeps a hand-set width when a reference would move it", () => {
    const bands = POP.bandsDb.map((band) => Math.max(-80, Math.round(band * 10) / 10)).join(",");
    const reference = `${SONG}reference wide lufs=-10 lra=5 crest=8 width=0.9 bands=${bands}\n`;

    expect(compile(`${reference}master reference=wide width=0\n`, lookup(mix(0), stemMetricsFixture(-20))).automix.master.width).toBe(0);
    expect(compile(`${reference}master reference=wide\n`, lookup(mix(0), stemMetricsFixture(-20))).automix.master.width).toBeGreaterThan(1);
  });

  it("gives identical measurements an identical plan hash", () => {
    const first = compile(SONG, lookup(mix(2), stemMetricsFixture(-18)));
    const second = compile(SONG, lookup(mix(2), stemMetricsFixture(-18)));

    expect(second.plan.hash).toBe(first.plan.hash);
    expect(compile(SONG, lookup(mix(-2), stemMetricsFixture(-18))).plan.hash).not.toBe(first.plan.hash);
  });
});
