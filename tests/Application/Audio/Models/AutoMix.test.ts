import { describe, expect, it } from "vitest";

import { AUTOMIX_ANCHOR_LUFS, AUTOMIX_PROFILES, HPF_CEILING_HZ, MASKING_MAX_CUT_DB, MAX_TRIM_DB } from "@/Application/Audio/Config/AutoMixConfig";
import type { RenderPlanCompilation } from "@/Application/Audio/Interfaces/RenderPlanCompilation";
import type { StemMeasurementLookup } from "@/Application/Audio/Interfaces/StemMeasurementLookup";
import { RenderPlanCompiler } from "@/Application/Audio/Models/RenderPlanCompiler";
import { RenderPlanDiffer } from "@/Application/Audio/Models/RenderPlanDiffer";
import type { StemMetrics } from "@/Application/Audio/Types/StemMetrics";
import { ExpansionEngine } from "@/Domain/Music/Expansion/Models/ExpansionEngine";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import { stemMetricsFixture } from "@test/Fakes/StemMetricsFixture";

const SONG = `song tempo=120 key=C:major meter=4/4 seed=1 gen=1
form A:4
chords A: C | F | G | C
track lead sound=synth/saw-lead role=lead
track pad sound=synth/warm-pad role=pad
lead A notes "c5:1/4 e5:1/4 g5:1/4 c6:1/4"
pad A chord voicing=spread "1 . . . 1 . . ."
`;

const NEUTRAL = AUTOMIX_PROFILES["neutral"]!;

function lookup(byTrack: Readonly<Record<string, StemMetrics>>): StemMeasurementLookup
{
  return {
    find: (_key, track) => (byTrack[track] === undefined ? null : { metrics: byTrack[track], fresh: true }),
    failure: () => null,
  };
}

const UNMEASURED: StemMeasurementLookup = { find: () => null, failure: () => null };

function compile(text: string, stems: StemMeasurementLookup = UNMEASURED): RenderPlanCompilation
{
  const score = ScoreParser.parse({ text });

  return RenderPlanCompiler.compile({ score, performed: ExpansionEngine.expand(score), dependencies: [], stems });
}

function gainOf(compilation: RenderPlanCompilation, track: string): number
{
  return compilation.plan.tracks.find((candidate) => candidate.id === track)?.gainDb ?? Number.NaN;
}

describe("AutoMix", () => {
  it("asks for one stem per sounding track and keeps the keys when only the fader moves", () => {
    const plain = compile(SONG);
    const louder = compile(`${SONG}mix lead level=-2 pan=0.3\n`);

    expect(plain.automix.pending.map((item) => item.plan.tracks[0]?.id)).toEqual(["lead", "pad"]);
    expect(plain.automix.tracks.every((decision) => decision.state === "measuring" && decision.trimDb === 0)).toBe(true);
    expect(louder.automix.pending.map((item) => item.key)).toEqual(plain.automix.pending.map((item) => item.key));
  });

  it("trims a track 10 dB too hot to its role target and bounds a larger correction", () => {
    const base = compile(SONG);
    const target = AUTOMIX_ANCHOR_LUFS + (NEUTRAL.loudnessLu["lead"] ?? 0);
    const staticGain = gainOf(base, "lead");
    const hot = compile(SONG, lookup({ lead: stemMetricsFixture(target + 10 - staticGain) }));
    const far = compile(SONG, lookup({ lead: stemMetricsFixture(target + 30 - staticGain) }));

    expect(hot.automix.tracks.find((decision) => decision.track === "lead")?.trimDb).toBe(-10);
    expect(gainOf(hot, "lead")).toBeCloseTo(staticGain - 10, 6);
    expect(far.automix.tracks.find((decision) => decision.track === "lead")?.trimDb).toBe(-MAX_TRIM_DB);
  });

  it("lets tracks sharing a role share its loudness", () => {
    const stems = lookup({ lead: stemMetricsFixture(-20), lead2: stemMetricsFixture(-20) });
    const alone = compile(SONG, stems);
    const shared = compile(`${SONG}track lead2 sound=synth/saw-lead role=lead\nlead2 A notes "c5:1/4 e5:1/4 g5:1/4 c6:1/4"\n`, stems);

    expect(gainOf(shared, "lead") - gainOf(alone, "lead")).toBeCloseTo(-3, 0);
  });

  it("mixes accompaniment through a guitar amp as guitar, forward of keys, and a lead guitar as lead", () => {
    const song =
      `${SONG}track rhythm sound=synth/saw-lead role=keys chain=guitar-crunch\ntrack organ sound=synth/saw-lead role=keys\nrhythm A chord "1 . 1 ."\norgan A chord "1 . 1 ."\nmaster profile=rock\n`;

    const guitarLead = song.replace("track lead sound=synth/saw-lead role=lead", "track lead sound=synth/saw-lead role=lead chain=guitar-lead");
    const stems = lookup({ rhythm: stemMetricsFixture(-5), organ: stemMetricsFixture(-5), lead: stemMetricsFixture(-5) });
    const mixed = compile(guitarLead, stems);
    const decisions = mixed.automix.tracks;
    const role = (track: string): string | undefined => decisions.find((decision) => decision.track === track)?.role;
    const rock = AUTOMIX_PROFILES["rock"]!;
    const forward = (rock.loudnessLu["guitar"] ?? 0) - (rock.loudnessLu["keys"] ?? 0);

    expect([role("rhythm"), role("organ"), role("lead")]).toEqual(["guitar", "keys", "lead"]);
    expect(gainOf(mixed, "rhythm") - gainOf(mixed, "organ")).toBeCloseTo(forward, 0);
  });

  it("keeps the score's level move as an offset on top of the trim", () => {
    const stems = lookup({ lead: stemMetricsFixture(-20) });

    expect(gainOf(compile(`${SONG}mix lead level=-3\n`, stems), "lead") - gainOf(compile(SONG, stems), "lead")).toBeCloseTo(-3, 6);
  });

  it("cuts the pad where it masks the lead, within the bound, and never cuts the lead", () => {
    const stems = lookup({ lead: stemMetricsFixture(-20), pad: stemMetricsFixture(-20) });
    const compiled = compile(SONG, stems);
    const pad = compiled.automix.tracks.find((decision) => decision.track === "pad");
    const lead = compiled.automix.tracks.find((decision) => decision.track === "lead");
    const padPlan = compiled.plan.tracks.find((track) => track.id === "pad");

    expect(pad?.cuts).toHaveLength(1);
    expect(pad?.cuts[0]?.against).toBe("lead");
    expect(pad?.cuts[0]?.gainDb).toBeLessThan(0);
    expect(pad?.cuts[0]?.gainDb).toBeGreaterThanOrEqual(-MASKING_MAX_CUT_DB);
    expect(lead?.cuts).toEqual([]);
    expect(padPlan?.inserts.some((insert) => insert.kind === "peq")).toBe(true);
  });

  it("bypasses the compressor on a flat stem and sets a dynamic stem's threshold, keeping the chain's shape", () => {
    const unmeasured = compile(SONG);
    const flat = compile(SONG, lookup({ pad: stemMetricsFixture(-20, { crestDb: 4 }) }));
    const dynamic = compile(SONG, lookup({ pad: stemMetricsFixture(-20, { crestDb: 14 }) }));
    const pad = (compilation: RenderPlanCompilation) => compilation.plan.tracks.find((track) => track.id === "pad")?.inserts ?? [];
    const ratio = (compilation: RenderPlanCompilation): unknown => (pad(compilation).find((insert) => insert.kind === "compressor")?.params as { ratio?: number } | undefined)?.ratio;

    expect(flat.automix.tracks.find((decision) => decision.track === "pad")?.compressor).toEqual({ kind: "removed", crestDb: 4 });
    expect(ratio(flat)).toBe(1);
    expect(dynamic.automix.tracks.find((decision) => decision.track === "pad")?.compressor).toEqual({ kind: "adaptive", thresholdDb: -14 });
    expect(ratio(dynamic)).toBeGreaterThan(1);

    expect(RenderPlanDiffer.structural(unmeasured.plan, flat.plan)).toBe(false);
    expect(RenderPlanDiffer.structural(flat.plan, dynamic.plan)).toBe(false);
  });

  it("sets the HPF under the lowest played note and spreads tracks sharing a role", () => {
    const compiled = compile(`${SONG}track keys2 sound=synth/glass-keys role=keys\ntrack keys sound=synth/glass-keys role=keys\nkeys A notes "c2:1/1"\nkeys2 A notes "c4:1/1"\n`);
    const decision = (track: string) => compiled.automix.tracks.find((candidate) => candidate.track === track);

    expect(decision("keys")?.hpfHz).toBe(82);
    expect(decision("lead")?.hpfHz).toBeGreaterThan(82);
    expect(decision("lead")?.hpfHz).toBeLessThanOrEqual(HPF_CEILING_HZ["lead"] ?? 0);
    expect([decision("keys2")?.pan, decision("keys")?.pan]).toEqual([-0.35, 0.35]);
  });

  it("leaves explicit pans, auto=off tracks and automix=off songs alone", () => {
    const stems = lookup({ lead: stemMetricsFixture(-10), pad: stemMetricsFixture(-10) });
    const off = compile(`${SONG}mix pad auto=off\n`, stems);
    const songOff = compile(`${SONG}master automix=off\n`, stems);
    const staticOff = compile(`${SONG}master automix=off\n`);

    expect(off.automix.tracks.find((decision) => decision.track === "pad")).toMatchObject({ state: "off", trimDb: 0, cuts: [], hpfHz: null });
    expect(songOff.automix).toMatchObject({ enabled: false, tracks: [] });
    expect(songOff.automix.pending.map((item) => item.identity)).toEqual(["#premaster"]);
    expect(songOff.plan.hash).toBe(staticOff.plan.hash);
  });

  it("switches single decisions off per track and lets a hand-set brightness own the tone", () => {
    const stems = lookup({ lead: stemMetricsFixture(-20), pad: stemMetricsFixture(-20, { crestDb: 4 }) });
    const compiled = compile(`${SONG}mix pad autocuts=off autocomp=off autotrim=off ; lead brightness=0.4\n`, stems);
    const pad = compiled.automix.tracks.find((decision) => decision.track === "pad");

    expect(pad).toMatchObject({ trimDb: 0, compressor: null, cuts: [] });
    expect(pad?.hpfHz).not.toBeNull();
    expect(pad?.optedOut).toEqual(["trim", "comp", "cuts"]);
    expect(compiled.automix.tracks.find((decision) => decision.track === "lead")?.optedOut).toEqual(["tilt"]);
  });

  it("gives identical input an identical plan hash and new measurements a new one", () => {
    const first = compile(SONG, lookup({ lead: stemMetricsFixture(-20), pad: stemMetricsFixture(-24) }));
    const second = compile(SONG, lookup({ lead: stemMetricsFixture(-20), pad: stemMetricsFixture(-24) }));
    const changed = compile(SONG, lookup({ lead: stemMetricsFixture(-20), pad: stemMetricsFixture(-30) }));

    expect(second.plan.hash).toBe(first.plan.hash);
    expect(changed.plan.hash).not.toBe(first.plan.hash);
  });
});
