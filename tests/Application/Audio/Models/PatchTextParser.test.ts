import { describe, expect, it } from "vitest";

import { PatchTextParser } from "@/Application/Audio/Models/PatchTextParser";
import { RenderPlanCompiler } from "@/Application/Audio/Models/RenderPlanCompiler";
import { ExpansionEngine } from "@/Domain/Music/Expansion/Models/ExpansionEngine";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";

const RECIPE =
  "osc saw level=0.5 | osc saw level=0.3 fine=9 | filter lp cutoff=900 res=1.1 | env fenv a=0.4 d=0.6 s=0.5 r=0.6 -> filter.cutoff amount=2 | env amp a=0.3 d=0.4 s=0.8 r=0.8 -> amp | lfo wobble shape=sine rate=0.6 -> filter.cutoff amount=0.4 | gain level=0.9";

describe("PatchTextParser", () => {
  it("parses the recipe into nodes with an implicit amp envelope", () => {
    const parsed = PatchTextParser.parse(RECIPE);

    expect(parsed.ok).toBe(true);
    const nodes = parsed.ok ? parsed.nodes : [];

    expect(nodes.map((node) => node.kind)).toEqual(["osc", "osc", "filter", "env", "env", "lfo", "gain"]);
    const filterEnv = nodes[3];

    expect(filterEnv?.kind === "env" ? filterEnv.target : "").toBe("filterCutoff");

    const withoutAmp = PatchTextParser.parse("osc sine level=0.8");
    const fallback = withoutAmp.ok ? withoutAmp.nodes : [];
    const implicitAmp = fallback.at(-1);

    expect(implicitAmp?.kind).toBe("env");
    expect(implicitAmp?.kind === "env" ? implicitAmp.target : "").toBe("amp");
  });

  it("returns actionable errors for unknown kinds, parameters and targets", () => {
    for (
      const [recipe, expected] of [
        ["oscilator saw", "unknown patch node kind"],
        ["osc saw cutoff=100", "unknown osc parameter"],
        ["env amp a=0.1", "env needs a target"],
        ["lfo wobble -> wobble", "unknown modulation target"],
        ["distortion wobble=0.2", "unknown distortion parameter"],
        ["chorus rate=0.001", "rateHz must be within 0.01..10"],
        ["reverb room=1.5", "room must be within 0..1"],
        ["osc saw | mix m1 with=missing", "must be an earlier node"],
      ] as const
    ) {
      const parsed = PatchTextParser.parse(recipe);

      expect(parsed.ok, recipe).toBe(false);
      expect(parsed.ok ? "" : parsed.error).toContain(expected);
    }
  });

  it("parses the SFX effect nodes and node-sourced mixes", () => {
    const recipe =
      "osc saw level=0.5 | filter lp cutoff=900 res=1.1 | distortion dist1 drive=0.6 tone=0.4 mix=0.8 | chorus ch1 rate=2 depth=0.4 mix=0.5 | reverb rev1 room=0.7 damp=0.3 mix=0.4 | mix m1 with=filter1 level=0.5 | mix m2 with=dist1 level=0.3";

    const parsed = PatchTextParser.parse(recipe);

    expect(parsed.ok).toBe(true);
    const nodes = parsed.ok ? parsed.nodes : [];

    expect(nodes.map((node) => node.kind)).toEqual(["osc", "filter", "distortion", "chorus", "reverb", "mix", "mix", "env"]);
    const distortion = nodes[2];
    const chorus = nodes[3];
    const reverb = nodes[4];
    const mix = nodes[5];

    expect(distortion?.kind === "distortion" ? [distortion.drive, distortion.tone, distortion.mix] : []).toEqual([0.6, 0.4, 0.8]);
    expect(chorus?.kind === "chorus" ? chorus.rateHz : 0).toBe(2);
    expect(reverb?.kind === "reverb" ? [reverb.room, reverb.damp, reverb.mix] : []).toEqual([0.7, 0.3, 0.4]);
    expect(mix?.kind === "mix" ? mix.source : "").toBe("filter1");
    expect(mix?.kind === "mix" ? mix.level : 0).toBe(0.5);

    const defaults = PatchTextParser.parse("osc saw | distortion | chorus | reverb");

    expect(defaults.ok).toBe(true);
    const built = defaults.ok ? defaults.nodes : [];
    const defaultDistortion = built[1];
    const defaultChorus = built[2];
    const defaultReverb = built[3];

    expect(defaultDistortion?.kind === "distortion" ? [defaultDistortion.drive, defaultDistortion.tone, defaultDistortion.mix] : []).toEqual([0.5, 0.5, 1]);
    expect(defaultChorus?.kind === "chorus" ? [defaultChorus.rateHz, defaultChorus.depth, defaultChorus.mix] : []).toEqual([1.5, 0.5, 0.5]);
    expect(defaultReverb?.kind === "reverb" ? [defaultReverb.room, defaultReverb.damp, defaultReverb.mix] : []).toEqual([0.6, 0.5, 0.35]);
  });

  it("resolves new modulation targets and their default amounts", () => {
    const parsed = PatchTextParser.parse("osc saw | distortion | chorus | reverb | env e1 a=0.1 d=0.1 s=0.5 r=0.1 -> drive | lfo l1 rate=2 -> depth | env e2 a=0.1 d=0.1 s=0.5 r=0.1 -> reverb");

    expect(parsed.ok).toBe(true);
    const nodes = parsed.ok ? parsed.nodes : [];
    const driveEnv = nodes.find((node) => node.kind === "env" && node.id === "e1");
    const depthLfo = nodes.find((node) => node.kind === "lfo" && node.id === "l1");
    const reverbEnv = nodes.find((node) => node.kind === "env" && node.id === "e2");

    expect(driveEnv?.kind === "env" ? [driveEnv.target, driveEnv.amount] : []).toEqual(["distortionDrive", 0.5]);
    expect(depthLfo?.kind === "lfo" ? [depthLfo.target, depthLfo.amount] : []).toEqual(["chorusDepth", 0.5]);
    expect(reverbEnv?.kind === "env" ? [reverbEnv.target, reverbEnv.amount] : []).toEqual(["reverbMix", 0.3]);
  });

  it("parses zzfx nodes with aliases, defaults and settable fields", () => {
    const parsed = PatchTextParser.parse("zzfx zap v=2 rnd=0 freq=660 wave=2 curve=1 | gain g1 level=0.8 | param pitch = zap.frequency range=200..800 default=660");

    expect(parsed.ok).toBe(true);
    const nodes = parsed.ok ? parsed.nodes : [];
    const zap = nodes[0];

    expect(zap?.kind).toBe("zzfx");
    expect(zap?.kind === "zzfx" ? [zap.params.volume, zap.params.randomness, zap.params.frequency, zap.params.shape, zap.params.shapeCurve] : []).toEqual([2, 0, 660, 2, 1]);
    expect(zap?.kind === "zzfx" ? [zap.params.release, zap.params.sustainVolume, zap.params.tremolo] : []).toEqual([0.1, 1, 0]);
    expect(parsed.ok ? parsed.macros[0] : null).toEqual({ name: "pitch", node: "zap", param: "frequency", min: 200, max: 800, curve: "linear", default: 660 });

    const bare = PatchTextParser.parse("zzfx");

    expect(bare.ok).toBe(true);
    expect(bare.ok ? bare.nodes[0]?.kind : "").toBe("zzfx");
  });

  it("rejects malformed zzfx fields with the node and field named", () => {
    for (
      const [recipe, expected] of [
        ["zzfx zap freq=10", "frequency must be within 20..20000"],
        ["zzfx zap v=6", "volume must be within 0..5"],
        ["zzfx zap shape=1.5", "shape must be a whole number"],
        ["zzfx zap wobble=1", "unknown zzfx parameter `wobble`"],
      ] as const
    ) {
      const parsed = PatchTextParser.parse(recipe);

      expect(parsed.ok, recipe).toBe(false);
      expect(parsed.ok ? "" : parsed.error).toContain(expected);
    }
  });

  it("rejects hex, exponent and unit-suffixed numbers in node, param and vary lines", () => {
    for (
      const [recipe, expected] of [
        ["osc saw level=0x10", "level must be a number"],
        ["osc saw | param x = osc1.level range=0..1x", "range max=1x is not a number"],
        ["osc saw | param x = osc1.level range=0..1 default=1e3", "default=1e3 is not a number"],
        ["osc saw | vary osc1.level range=0..1x", "range max=1x is not a number"],
      ] as const
    ) {
      const parsed = PatchTextParser.parse(recipe);

      expect(parsed.ok, recipe).toBe(false);
      expect(parsed.ok ? "" : parsed.error).toContain(expected);
    }
  });

  it("parses param declarations and resolves omitted defaults from the node", () => {
    const parsed = PatchTextParser.parse(
      "osc saw level=0.7 | filter lp cutoff=1200 res=1 | param bright = filter1.cutoffHz range=400..6000 curve=exp default=2000 | param wobble = osc1.level range=0..1",
    );

    expect(parsed.ok).toBe(true);
    const macros = parsed.ok ? parsed.macros : [];

    expect(macros).toHaveLength(2);
    expect(macros[0]).toEqual({ name: "bright", node: "filter1", param: "cutoffHz", min: 400, max: 6000, curve: "exp", default: 2000 });
    expect(macros[1]).toEqual({ name: "wobble", node: "osc1", param: "level", min: 0, max: 1, curve: "linear", default: 0.7 });

    const aliased = PatchTextParser.parse("osc saw | param attack = amp.attackS range=0.001..2 curve=lin");

    expect(aliased.ok).toBe(true);
    expect(aliased.ok ? aliased.macros[0]?.curve : "").toBe("linear");
    expect(aliased.ok ? aliased.macros[0]?.default : 0).toBe(0.005);
  });

  it("returns actionable errors for malformed param declarations", () => {
    for (
      const [recipe, expected] of [
        ["osc saw | param", "param needs a name"],
        ["osc saw | param bright filter1.cutoffHz range=1..2", "needs `=`"],
        ["osc saw | param bright = filter1.cutoffHz", "needs `range=min..max`"],
        ["osc saw | param bright = filter1.cutoffHz range=2..1", "min < max"],
        ["osc saw | param bright = filter1 range=1..2", "must be `<node>.<param>`"],
        ["osc saw | param bright = filter9.cutoffHz range=1..2", "node `filter9` does not exist"],
        ["osc saw | filter lp | param bright = filter1.cutoff range=1..2", "has no settable field `cutoff` (settable: cutoffHz, resonance)"],
        ["osc saw | param bright = osc1.pitch range=1..2", "has no settable field `pitch` (settable: level)"],
        ["osc saw | param 1bright = osc1.level range=0..1", "must match ^[A-Za-z_]"],
        ["osc saw | param bright = osc1.level range=0..1 curve=log", "unknown curve `log`"],
        ["osc saw | param bright = osc1.level range=0..1 wobble=1", "unknown parameter `wobble`"],
        ["osc saw | param bright = osc1.level range=0..1 curve=exp", "exp curve needs positive range bounds"],
        ["osc saw | param bright = osc1.level range=0..1 default=2", "default 2 must be within 0..1"],
        ["osc saw | param bright = osc1.level range=0..1 | param bright = osc1.level range=0..1", "duplicate patch macro name"],
      ] as const
    ) {
      const parsed = PatchTextParser.parse(recipe);

      expect(parsed.ok, recipe).toBe(false);
      expect(parsed.ok ? "" : parsed.error).toContain(expected);
    }
  });

  it("parses vary declarations and keeps them out of the node list", () => {
    const parsed = PatchTextParser.parse("osc saw level=0.7 | filter lp cutoff=1200 res=1 | vary osc1.fineCents range=-30..30 | vary filter1.cutoffHz range=800..2400");

    expect(parsed.ok).toBe(true);

    expect(parsed.ok ? parsed.varies : []).toEqual([
      { node: "osc1", param: "fineCents", min: -30, max: 30 },
      { node: "filter1", param: "cutoffHz", min: 800, max: 2400 },
    ]);

    expect(parsed.ok ? parsed.nodes.length : 0).toBe(3);

    const plain = PatchTextParser.parse("osc saw");

    expect(plain.ok ? plain.varies : null).toEqual([]);

    const tap = PatchTextParser.parse("zzfx tap v=4 freq=2100 | vary tap.freq range=1700..2500 | vary tap.v range=3.5..4.5");

    expect(tap.ok ? tap.varies.map((vary) => vary.param) : tap.error).toEqual(["frequency", "volume"]);
  });

  it("returns actionable errors for malformed vary declarations", () => {
    for (
      const [recipe, expected] of [
        ["osc saw | vary", "vary needs `<node>.<param>`"],
        ["osc saw | vary osc1 range=1..2", "must be `<node>.<param>`"],
        ["osc saw | vary osc1.level", "needs `range=min..max`"],
        ["osc saw | vary osc1.level range=2..1", "min < max"],
        ["osc saw | vary osc1.level range=x..2", "range min=x is not a number"],
        ["osc saw | vary osc1.level wobble=1", "unknown parameter `wobble` (range)"],
        ["osc saw | vary filter9.cutoffHz range=1..2", "node `filter9` does not exist"],
        ["osc saw | filter lp | vary filter1.cutoff range=1..2", "has no numeric field `cutoff` (fields: cutoffHz, resonance)"],
        ["osc saw | vary osc1.pitch range=1..2", "has no numeric field `pitch` (fields: level, octave, semitone, fineCents, pulseWidth)"],
      ] as const
    ) {
      const parsed = PatchTextParser.parse(recipe);

      expect(parsed.ok, recipe).toBe(false);
      expect(parsed.ok ? "" : parsed.error).toContain(expected);
    }
  });

  it("caps the graph by the engine cost estimate", () => {
    const heavy = `osc saw | ${"reverb room=0.5 | ".repeat(13)}`;
    const rejected = PatchTextParser.parse(heavy);

    expect(rejected.ok).toBe(false);
    expect(rejected.ok ? "" : rejected.error).toContain("patch cost estimate 54 exceeds 48");

    const accepted = PatchTextParser.parse("osc saw | reverb room=0.5 | chorus rate=1 | gain level=0.8");

    expect(accepted.ok).toBe(true);

    const zzfxHeavy = `${Array.from({ length: 16 }, () => "zzfx").join(" | ")} | ${Array.from({ length: 8 }, () => "distortion").join(" | ")}`;
    const zzfxRejected = PatchTextParser.parse(zzfxHeavy);

    expect(zzfxRejected.ok).toBe(false);
    expect(zzfxRejected.ok ? "" : zzfxRejected.error).toContain("patch cost estimate 49 exceeds 48");
  });

  it("compiles a patch line into a patch instrument and maps macros", () => {
    const text =
      `song tempo=120 key=C:major meter=4/4 seed=1 gen=1\nform A:8\nchords A: I\ntrack lead sound=patch/lead1 role=lead\npatch lead1 = ${RECIPE}\nmacro lead.brightness = sound.cutoff range=0.2..0.9 curve=exp default=0.5\nlead A line "1 - - -"\n`;

    const score = ScoreParser.parse({ text });
    const performed = ExpansionEngine.expand(score);
    const compilation = RenderPlanCompiler.compile({ score, performed, dependencies: [] });
    const instrument = compilation.plan.tracks[0]?.instrument;
    const params = instrument?.params as { nodes?: Array<{ kind: string; cutoffHz?: number }> } | undefined;
    const filter = params?.nodes?.find((node) => node.kind === "filter");

    expect(instrument?.kind).toBe("patch");
    expect(compilation.warnings).toEqual([]);
    expect(filter?.cutoffHz).toBeGreaterThan(250);
    expect(filter?.cutoffHz).toBeLessThan(6_000);
  });

  it("falls back with a warning when the patch recipe cannot compile", () => {
    const text = 'song tempo=120 key=C:major meter=4/4 seed=1 gen=1\nform A:8\nchords A: I\ntrack lead sound=patch/lead1 role=lead\npatch lead1 = osc saw cutoff=100\nlead A line "1 - - -"\n';
    const score = ScoreParser.parse({ text });
    const compilation = RenderPlanCompiler.compile({ score, performed: ExpansionEngine.expand(score), dependencies: [] });

    expect(compilation.plan.tracks[0]?.instrument.kind).toBe("synth");
    expect(compilation.warnings[0]?.message).toContain("could not be compiled");
  });
});
