import { describe, expect, it } from "vitest";

import { LOUDNESS_TARGET_PRESETS } from "@/Application/Audio/Config/DefaultMixChainConfig";
import { DEFAULT_REVERB_ROOM, DEFAULT_REVERB_SPACE } from "@/Application/Audio/Config/ReverbSpacesConfig";
import { RenderPlanCompiler } from "@/Application/Audio/Models/RenderPlanCompiler";
import { ExpansionEngine } from "@/Domain/Music/Expansion/Models/ExpansionEngine";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import { ScoreTransactionEngine } from "@/Domain/Transactions/Models/ScoreTransactionEngine";
import { MixDrawerModel } from "@/Views/Models/Song/Models/MixDrawerModel";
import { EXAMPLE_SCORE } from "@test/ScoreFixtures";

function parsedScore(text: string): ReturnType<typeof ScoreParser.parse>
{
  return ScoreParser.parse({ text });
}

function compiledPlan(text: string): ReturnType<typeof RenderPlanCompiler.compile>["plan"]
{
  const score = parsedScore(text);

  return RenderPlanCompiler.compile({ score, performed: ExpansionEngine.expand(score), dependencies: [] }).plan;
}

function frozenScore(): string
{
  const result = ScoreTransactionEngine.applyBatch(EXAMPLE_SCORE, [{ kind: "freezeClip", address: { track: "drums", section: "A", occurrence: null, variant: null } }]);

  if (!result.ok) {
    throw new Error(result.error);
  }

  return result.text;
}

describe("MixDrawerModel", () => {
  it("lists declared macros first, then fallback mix controls a macro does not already name", () => {
    const score = parsedScore(EXAMPLE_SCORE);
    const performed = ExpansionEngine.expand(score);
    const strip = MixDrawerModel.build(score, performed.macros, compiledPlan(EXAMPLE_SCORE), "pad");

    expect(strip.controls.map((control) => `${control.kind}:${control.name}`)).toEqual(["macro:brightness", "mix:space", "mix:room"]);
    expect(strip.controls[0]).toMatchObject({ target: "sound.cutoff", active: true, display: "0.5" });

    const space = strip.controls.find((control) => control.kind === "mix" && control.name === "space");

    expect(space?.value01).toBeCloseTo(0.251, 3);
  });

  it("marks a generator macro inactive after the clip freezes", () => {
    const text = frozenScore();
    const score = parsedScore(text);
    const strip = MixDrawerModel.build(score, ExpansionEngine.expand(score).macros, compiledPlan(text), "drums");

    expect(strip.controls[0]).toMatchObject({ kind: "macro", name: "energy", active: false });
  });

  it("reads fader, pan, sends and automation from the score and plan", () => {
    const score = parsedScore(EXAMPLE_SCORE);
    const macros = ExpansionEngine.expand(score).macros;
    const plan = compiledPlan(EXAMPLE_SCORE);
    const bass = MixDrawerModel.build(score, macros, plan, "bass");
    const lead = MixDrawerModel.build(score, macros, plan, "lead");

    expect(bass.levelDb).toBe(3);
    expect(bass.pan).toBe(0);
    expect(bass.sends[0]?.bus).toBe("fx");
    expect(bass.sends[0]?.gainDb).toBeCloseTo(-20, 2);
    expect(lead.sends[0]?.gainDb).toBeCloseTo(-9.12, 2);
    expect(lead.automation).toEqual([]);
  });

  it("narrows the score's automation lines to the selected track", () => {
    const text = `${EXAMPLE_SCORE}\nauto lead.level A -3 -> 0\nauto bass.pan A#2 0.2@1`;
    const score = parsedScore(text);
    const macros = ExpansionEngine.expand(score).macros;

    const lead = MixDrawerModel.build(score, macros, compiledPlan(text), "lead");

    expect(lead.automation).toEqual([{ target: "level", section: "A", points: 2 }]);
  });

  it("reads the master loudness and target from the score, falling back to the plan", () => {
    const score = parsedScore(EXAMPLE_SCORE);
    const declared = parsedScore(EXAMPLE_SCORE.replace("master target=streaming", "master target=streaming loudness=-3"));

    expect(MixDrawerModel.master(score, compiledPlan(EXAMPLE_SCORE))).toMatchObject({
      loudnessDb: LOUDNESS_TARGET_PRESETS["streaming"]?.loudnessGainDb,
      target: "streaming",
    });

    expect(MixDrawerModel.master(declared, null)).toMatchObject({ loudnessDb: -3, target: "streaming" });
  });

  it("shows the reverb space the compiler plays: the declared one, else the default", () => {
    const declared = parsedScore(EXAMPLE_SCORE.replace("master target=streaming", "master target=streaming reverb=hall room=0.8"));
    const unknown = parsedScore(EXAMPLE_SCORE.replace("master target=streaming", "master target=streaming reverb=freeverb room=7"));

    expect(MixDrawerModel.master(declared, null)).toMatchObject({ reverbSpace: "hall", reverbRoom: 0.8 });
    expect(MixDrawerModel.master(unknown, null)).toMatchObject({ reverbSpace: DEFAULT_REVERB_SPACE, reverbRoom: 1 });
    expect(MixDrawerModel.master(parsedScore(EXAMPLE_SCORE), null)).toMatchObject({ reverbSpace: DEFAULT_REVERB_SPACE, reverbRoom: DEFAULT_REVERB_ROOM });
  });
});
