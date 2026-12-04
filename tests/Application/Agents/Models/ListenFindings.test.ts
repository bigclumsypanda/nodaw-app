import { describe, expect, it } from "vitest";

import { ListenFindings } from "@/Application/Agents/Models/ListenFindings";
import type { AutoMasterReport } from "@/Application/Audio/Interfaces/AutoMasterReport";
import type { AutoMixMasking } from "@/Application/Audio/Interfaces/AutoMixMasking";
import { RenderPlanCompiler } from "@/Application/Audio/Models/RenderPlanCompiler";
import { TempoMapBuilder } from "@/Application/Audio/Models/TempoMapBuilder";
import { ExpansionEngine } from "@/Domain/Music/Expansion/Models/ExpansionEngine";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import { autoMasterReportFixture } from "@test/Fakes/AutoMasterReportFixture";
import { EXAMPLE_SCORE } from "@test/ScoreFixtures";

function compile(text: string)
{
  const score = ScoreParser.parse({ text });
  const performed = ExpansionEngine.expand(score);
  const compilation = RenderPlanCompiler.compile({ score, performed, dependencies: [] });

  return { score, performed, plan: compilation.plan, framesAt: TempoMapBuilder.build(score, performed).framesAt };
}

function harmonyTracksOf(score: ReturnType<typeof compile>["score"]): ReadonlySet<string>
{
  const harmony = new Set<string>();

  for (const track of score.tracks) {
    if (track.role !== "drums" && track.role !== "fx" && !/^(?:kit|drum|sfx)\//u.test(track.sound)) {
      harmony.add(track.name);
    }
  }

  for (const layer of score.layers) {
    const parent = score.tracks.find((track) => track.name === layer.parent);

    if (parent !== undefined && harmony.has(parent.name)) {
      harmony.add(layer.name);
    }
  }

  return harmony;
}

function build(
  text: string,
  metrics: Record<string, unknown> | null,
  options: { dependencyIds?: readonly string[]; loopRequested?: boolean; residualMasking?: readonly AutoMixMasking[]; master?: AutoMasterReport; toFrame?: number; solo?: readonly string[] } = {},
)
{
  const compiled = compile(text);

  return ListenFindings.build({
    ...compiled,
    fromFrame: 0,
    toFrame: options.toFrame ?? 48_000 * 8,
    metrics,
    dependencyIds: options.dependencyIds ?? [],
    loopRequested: options.loopRequested ?? false,
    harmonyTracks: harmonyTracksOf(compiled.score),
    residualMasking: options.residualMasking ?? [],
    master: options.master ?? null,
    solo: options.solo ?? null,
  });
}

const CLEAN = `song tempo=120 key=C:major meter=4/4 seed=1 gen=1
form A:4
chords A: C
track lead sound=synth/saw-lead role=lead
lead A notes "c4:1/1 e4:1/1 g4:1/1 c5:1/1"
`;

function playing(tracks: readonly string[], rests: readonly string[] = []): string
{
  return [
    "song tempo=120 key=C:major meter=4/4 seed=1 gen=1",
    "form A:4",
    "chords A: C",
    ...[...tracks, ...rests].map((track) => `track ${track} sound=synth/saw-lead role=lead`),
    ...tracks.map((track, index) => `${track} A notes "${["c2", "g2", "e3", "c4", "g4", "e5", "c6"][index] ?? "c7"}:1/1"`),
  ].join("\n");
}

describe("ListenFindings", () => {
  it("reports technical faults with locations", () => {
    const nonFinite = build(CLEAN, { loudness: { nonFinite: 3, truePeakDb: -2, integratedLufs: -14 } });

    expect(nonFinite.findings.some((finding) => finding.id === "non-finite" && finding.class === "fault")).toBe(true);

    const ceiling = build(CLEAN, { loudness: { nonFinite: 0, truePeakDb: 0.4, integratedLufs: -14 } });

    expect(ceiling.findings.some((finding) => finding.id === "ceiling" && finding.class === "fault")).toBe(true);
  });

  it("reports masking the automatic cuts could not clear as an observation", () => {
    const result = build(playing(["lead", "pad"]), null, { residualMasking: [{ track: "lead", by: "pad", hz: 1_600, excessDb: 4.5 }] });
    const masking = result.findings.find((finding) => finding.id === "masking:lead:pad");

    expect(masking?.class).toBe("observation");
    expect(masking?.evidence).toContain("lead is masked by pad around 1600 Hz");

    const silent = build(playing(["lead"], ["pad"]), null, { residualMasking: [{ track: "lead", by: "pad", hz: 1_600, excessDb: 4.5 }] });

    expect(silent.findings.some((finding) => finding.id.startsWith("masking:"))).toBe(false);
  });

  it("leaves mix findings out of a solo and names the silent track", () => {
    const masking = [{ track: "lead", by: "pad", hz: 1_600, excessDb: 4.5 }];
    const solo = build(playing(["lead", "pad"]), { loudness: { nonFinite: 0, truePeakDb: -40, samplePeak: 0, integratedLufs: null } }, { residualMasking: masking, solo: ["lead"] });

    expect(solo.findings.some((finding) => finding.id.startsWith("masking:"))).toBe(false);
    expect(solo.findings.find((finding) => finding.id === "silent")?.evidence).toBe("lead is silent in this range (solo render)");
  });

  it("names the bands farthest from the tonal target and the automatic EQ", () => {
    const measuredBandsDb = Array.from({ length: 30 }, (_, index) => (index === 10 ? -15 : -20));
    const master = autoMasterReportFixture({ profile: "pop", measuredBandsDb, bands: [{ shape: "peak", hz: 220, gainDb: -2, q: 1 }] });
    const tonal = build(CLEAN, null, { master }).findings.find((finding) => finding.id === "tonal-distance");

    expect(tonal?.evidence).toContain("vs the pop curve");
    expect(tonal?.evidence).toContain("+3.0 dB at 250 Hz");
    expect(tonal?.evidence).toContain("automatic EQ -2 dB @ 220 Hz");
    expect(tonal?.evidence).not.toContain("through the master");

    const masteredBandsDb = Array.from({ length: 30 }, () => -20);
    const mastered = build(CLEAN, null, { master: { ...master, masteredBandsDb } }).findings.find((finding) => finding.id === "tonal-distance");

    expect(mastered?.evidence).toContain("through the master (automatic EQ, glue, master chain)");
  });

  it("flags a missing asset against the project lock", () => {
    const compiled = compile(CLEAN);
    const plan = { ...compiled.plan, dependencies: [{ id: "pack/demo", version: "1.0.0", hash: "abc" }] };

    const result = ListenFindings.build({
      ...compiled,
      plan,
      fromFrame: 0,
      toFrame: 48_000 * 8,
      metrics: null,
      dependencyIds: [],
      loopRequested: false,
      harmonyTracks: harmonyTracksOf(compiled.score),
      residualMasking: [],
      master: null,
    });

    expect(result.findings.some((finding) => finding.id === "missing:pack/demo" && finding.class === "fault")).toBe(true);
  });

  it("flags seam and loudness contract violations", () => {
    const seam = build(CLEAN, { seam: { periodRms: 0.3, delta: 0.5 }, loudness: { nonFinite: 0, truePeakDb: -3, integratedLufs: -14 } }, { loopRequested: true });

    expect(seam.findings.some((finding) => finding.id === "seam" && finding.class === "contract")).toBe(true);

    const loud = `song tempo=120 key=C:major meter=4/4 seed=1 gen=1\nform A:4\nchords A: C\ntrack lead sound=synth/saw-lead role=lead\nlead A notes "c4:1/1"\nmaster target=streaming\n`;
    const loudness = build(loud, { loudness: { nonFinite: 0, truePeakDb: -3, integratedLufs: -20 } });

    expect(loudness.findings.some((finding) => finding.id === "loudness" && finding.class === "contract")).toBe(true);

    const part = build(loud, { loudness: { nonFinite: 0, truePeakDb: -3, integratedLufs: -20 } }, { toFrame: 48_000 * 2 });

    expect(part.findings.find((finding) => finding.id === "loudness")?.class).toBe("observation");
  });

  it("describes the strongest residual masking pairs and lists the rest in one line", () => {
    const pairs = ["violins", "violas", "cellos", "choir", "horns"].map((track, index) => ({ track, by: "trumpets", hz: 400, excessDb: index + 1 }));
    const result = build(playing(["violins", "violas", "cellos", "choir", "horns", "trumpets"]), null, { residualMasking: pairs });
    const masking = result.findings.filter((finding) => finding.id.endsWith(":trumpets") || finding.id === "masking:more");

    expect(masking.map((finding) => finding.id)).toEqual(["masking:horns:trumpets", "masking:choir:trumpets", "masking:cellos:trumpets", "masking:more"]);
    expect(masking[3]?.evidence).toBe("2 weaker masking pairs: trumpets→violas, trumpets→violins; doublings are often intended");
  });

  it("reports no faults for the P-4 example at the measured streaming numbers", () => {
    const result = build(EXAMPLE_SCORE, { loudness: { nonFinite: 0, truePeakDb: -1.3, integratedLufs: -14.0 } });

    expect(result.findings.filter((finding) => finding.class === "fault")).toEqual([]);
    expect(result.findings.some((finding) => finding.id === "loudness")).toBe(false);
  });

  it("names the P-6 example: F# over C is reported as #11", () => {
    const fixture = `song tempo=120 key=C:major meter=4/4 seed=1 gen=1
form A:4
chords A: C
track lead sound=synth/saw-lead role=lead
lead A notes "c4:1/1 f#4:1/1 g4:1/1 c5:1/1"
`;

    const result = build(fixture, { loudness: { nonFinite: 0, truePeakDb: -3, integratedLufs: -14 } });
    const nonChord = result.findings.find((finding) => finding.id === "non-chord-tones");

    expect(nonChord?.class).toBe("observation");
    expect(nonChord?.evidence).toContain("#11 over C");
    expect(nonChord?.evidence).toContain("1 non-chord tone");
    expect(result.findings.every((finding) => finding.class === "observation")).toBe(true);
    expect(result.summary).toContain("observation");
    expect(result.summary).not.toContain("fault");
  });

  it("treats the extensions of a 9th chord as chord tones", () => {
    const fixture = `song tempo=120 key=C:major meter=4/4 seed=1 gen=1
form A:4
chords A: G9
track lead sound=synth/saw-lead role=lead
lead A notes "g4:1/1 a4:1/1 f4:1/1 d5:1/1"
`;

    const result = build(fixture, { loudness: { nonFinite: 0, truePeakDb: -3, integratedLufs: -14 } });

    expect(result.findings.some((finding) => finding.id === "non-chord-tones")).toBe(false);
  });

  it("excludes drum and fx tracks from harmony observations", () => {
    const drums = `song tempo=120 key=C:major meter=4/4 seed=1 gen=1
form A:4
chords A: C
track drums sound=drum/kit-trap role=drums
drums A "k . . . s . . . k . . . s . . ."
`;

    const result = build(drums, { loudness: { nonFinite: 0, truePeakDb: -3, integratedLufs: -14 } });

    expect(result.findings.some((finding) => finding.id === "non-chord-tones")).toBe(false);
  });

  it("reports a silent range without band-balance noise", () => {
    const result = build(CLEAN, {
      loudness: { nonFinite: 0, truePeakDb: 0, samplePeak: 0, integratedLufs: null },
      bands: { lowDb: -120, midDb: -120, highDb: -120 },
    });

    expect(result.findings.some((finding) => finding.id === "silent")).toBe(true);
    expect(result.findings.some((finding) => finding.id === "bands")).toBe(false);
  });

  it("counts all non-chord tones and shows examples", () => {
    const fixture = `song tempo=120 key=C:major meter=4/4 seed=1 gen=1
form A:4
chords A: C
track lead sound=synth/saw-lead role=lead
lead A notes "c4:1/1 f#4:1/1 g#4:1/1 a#4:1/1"
`;

    const result = build(fixture, { loudness: { nonFinite: 0, truePeakDb: -3, integratedLufs: -14 } });
    const nonChord = result.findings.find((finding) => finding.id === "non-chord-tones");

    expect(nonChord?.evidence).toContain("3 non-chord tones");
    expect(nonChord?.evidence).toContain("e.g.");
  });

  it("does not order fixes for a dense, clean mix", () => {
    const dense = `song tempo=120 key=C:major meter=4/4 seed=1 gen=1
form A:4
chords A: C
track pad sound=synth/warm-pad role=pad
track lead sound=synth/saw-lead role=lead
track bass sound=synth/sub-bass role=bass
pad A chord voicing=spread "1 . . . 1 . . ."
lead A notes "c5:1/1 e5:1/1 g5:1/1 c6:1/1"
bass A line "c1 . c2 . c1 . c2 ."
`;

    const result = build(dense, {
      loudness: { nonFinite: 0, truePeakDb: -1.2, integratedLufs: -13.5 },
      bands: { lowDb: -30, midDb: -28, highDb: -34 },
      transients: [],
    });

    expect(result.findings.every((finding) => finding.class === "observation")).toBe(true);
    expect(result.summary).not.toContain("fault");
  });
});
