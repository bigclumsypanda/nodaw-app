import { describe, expect, it } from "vitest";

import { RenderPlanCompiler } from "@/Application/Audio/Models/RenderPlanCompiler";
import { StemPlanBuilder } from "@/Application/Audio/Models/StemPlanBuilder";
import type { CompressorParams } from "@/Application/Audio/Types/CompressorParams";
import { ExpansionEngine } from "@/Domain/Music/Expansion/Models/ExpansionEngine";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import { EXAMPLE_SCORE } from "@test/ScoreFixtures";

function compile(text: string)
{
  const score = ScoreParser.parse({ text });

  return RenderPlanCompiler.compile({ score, performed: ExpansionEngine.expand(score), dependencies: [] });
}

describe("FxChainCompiler", () => {
  it("plays a track's chain in order before the role chain, and the role compressor steps aside for its own", () => {
    const compiled = compile(
      `${EXAMPLE_SCORE}fx lead = eq hp=90 250:-3:q1.2 10k:+2:highshelf | comp thr=-20 ratio=3 sc=bass | sat off | delay 1/8. pingpong mix=0.2 | reverb plate-dark mix=0.3 pre=20 | width width=1.4 mono=20\n`,
    );

    const lead = compiled.plan.tracks.find((track) => track.id === "lead")!;
    const plain = compile(EXAMPLE_SCORE).plan.tracks.find((track) => track.id === "lead")!;
    const kinds = lead.inserts.map((insert) => insert.kind);
    const own = kinds.slice(0, 5);

    expect(own).toEqual(["peq", "compressor", "delay", "reverb", "stereoImage"]);

    expect(lead.inserts[0]?.params).toEqual({
      bands: [{ shape: "lowCut", hz: 90, gainDb: 0, q: 0.71 }, { shape: "peak", hz: 250, gainDb: -3, q: 1.2 }, { shape: "highShelf", hz: 10_000, gainDb: 2, q: 0.71 }],
    });

    expect(lead.inserts[1]?.params).toMatchObject({ thresholdDb: -20, ratio: 3, attackMs: 10, sidechain: "bass" });
    expect(lead.inserts[2]?.params).toMatchObject({ sync: "1/8D", pingPong: true, mix: 0.2, bpm: 92 });
    expect(lead.inserts[3]?.params).toMatchObject({ space: "plate-dark", mix: 0.3, predelayFrames: 960 });
    expect(lead.inserts[4]?.params).toEqual({ width: 1.4, monoBelowHz: 40 });

    const roleCompressors = (track: typeof lead) => track.inserts.filter((insert) => insert.kind === "compressor" && (insert.params as CompressorParams).sidechain === null);

    expect(kinds.slice(5)).toEqual(plain.inserts.map((insert) => insert.kind));
    expect(roleCompressors(lead).map((insert) => (insert.params as CompressorParams).ratio)).toEqual([1]);
    expect(roleCompressors(plain).map((insert) => (insert.params as CompressorParams).ratio)).not.toEqual([1]);
  });

  it("leaves out a reverb space that does not exist, with a warning", () => {
    const compiled = compile(`${EXAMPLE_SCORE}fx pad = reverb nowhere | sat drive=3\n`);
    const pad = compiled.plan.tracks.find((track) => track.id === "pad")!;

    expect(pad.inserts.filter((insert) => insert.kind === "saturation").map((insert) => insert.params)).toContainEqual({ driveDb: 3, tone: 0, mix: 1 });
    expect(pad.inserts.some((insert) => insert.kind === "reverb")).toBe(false);
    expect(compiled.warnings.find((warning) => warning.kind === "fx")?.message).toContain("reverb space `nowhere` does not exist");
  });

  it("breaks a sidechain loop at the chain's own compressor, opens the role high-pass for its own low cut, and caps a long synced delay", () => {
    const compiled = compile(`${EXAMPLE_SCORE.replace("song tempo=92", "song tempo=40")}fx drums = comp sc=bass\nfx lead = eq hp=60 | delay 1/2\n`);
    const drums = compiled.plan.tracks.find((track) => track.id === "drums")!;
    const lead = compiled.plan.tracks.find((track) => track.id === "lead")!;

    expect((drums.inserts[0]?.params as CompressorParams).sidechain).toBeNull();
    expect(compiled.warnings.map((warning) => warning.message).join(" ")).toContain("would close a sidechain loop");
    expect(lead.inserts.find((insert) => insert.kind === "hpf")?.params).toMatchObject({ cutoffHz: 20 });
    expect(lead.inserts.find((insert) => insert.kind === "delay")?.params).toMatchObject({ frames: 96_000, sync: null });
    expect(compiled.warnings.map((warning) => warning.message).join(" ")).toContain("longer than two seconds");
  });

  it("measures a stem with its chain's sidechain keyed from itself", () => {
    const plan = compile(`${EXAMPLE_SCORE}fx lead = comp sc=bass\n`).plan;
    const lead = plan.tracks.find((track) => track.id === "lead")!;
    const context = { role: "lead", mixRole: "lead", instrumentInserts: 1, fxInserts: 1, offsetDb: 0, explicitPan: false, autoOff: false, optedOut: new Set<never>(), parent: null };
    const stem = StemPlanBuilder.stem(plan, lead, context, [{ fromFrame: 0, toFrame: 96_000, weight: 1 }]);

    expect(stem?.plan.tracks[0]?.inserts.map((insert) => insert.kind)).toEqual(["compressor"]);
    expect(stem?.plan.tracks[0]?.inserts[0]?.params).toMatchObject({ sidechain: null, metered: true });
  });

  it("plays a bus chain after the bus's own stage and the master chain before the loudness gain", () => {
    const compiled = compile(`${EXAMPLE_SCORE}fx bus:drums = sat drive=3\nfx master = eq 9k:+1:highshelf\nfx bus:room = delay 1/8\n`);
    const drums = compiled.plan.buses.find((bus) => bus.id === "drums")!;
    const master = compiled.plan.master.inserts.map((insert) => insert.kind);

    expect(drums.inserts.map((insert) => insert.kind)).toEqual(["compressor", "saturation"]);
    expect(master.indexOf("peq", 1)).toBeLessThan(master.indexOf("loudnessGain"));
    expect(master.slice(-2)).toEqual(["softClip", "limiter"]);
    expect(compiled.plan.buses.some((bus) => bus.id === "fx-room")).toBe(false);
    expect(compiled.warnings.some((warning) => warning.track === "bus:room")).toBe(true);
  });

  it("plays an effect macro's value on its parameter", () => {
    const compiled = compile(
      `${EXAMPLE_SCORE}fx lead = comp@glue ratio=4 | eq 400:0\nmacro lead.glue = fx.glue.ratio range=1.5..6 default=6\nmacro lead.body = fx.eq.band1.gain range=-6..6 default=3\n`,
    );

    const lead = compiled.plan.tracks.find((track) => track.id === "lead")!;

    expect(lead.inserts.find((insert) => insert.kind === "compressor")?.params).toMatchObject({ ratio: 6 });
    expect(lead.inserts.find((insert) => insert.kind === "peq")?.params).toMatchObject({ bands: [{ hz: 400, gainDb: 3 }] });
  });

  it("stops the track at each song bar.beat for its beats and leaves out a stop past the end or inside the one before", () => {
    const compiled = compile(
      'song tempo=120 key=C:major meter=4/4 seed=1 gen=1\nform A:2 B:2\nchords A: I\nchords B: I\ntrack keys sound=synth/warm-pad role=keys\nkeys A chord "1"\nkeys B chord "1"\nfx keys = tapestop @2.3,2.4,3,9 beats=2 curve=2\n',
    );

    const insert = compiled.plan.tracks.find((track) => track.id === "keys")?.inserts.find((candidate) => candidate.kind === "tapestop");

    expect(insert?.params).toEqual({ stops: [{ atFrame: 144_000, lengthFrames: 48_000 }, { atFrame: 192_000, lengthFrames: 48_000 }], curve: 2 });
    expect(compiled.warnings.some((warning) => warning.kind === "fx" && warning.message.includes("2.4, 9.1"))).toBe(true);
  });
});
