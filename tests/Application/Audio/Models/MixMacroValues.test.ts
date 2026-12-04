import { describe, expect, it } from "vitest";

import { RenderPlanCompiler } from "@/Application/Audio/Models/RenderPlanCompiler";
import { ExpansionEngine } from "@/Domain/Music/Expansion/Models/ExpansionEngine";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";

const SONG = 'song tempo=120 key=C:major meter=4/4 seed=1 gen=1\nform A:2\nchords A: I\ntrack keys sound=synth/warm-pad role=keys\nkeys A chord "1 . 1 ."\n';

function keysTrack(lines: string)
{
  const score = ScoreParser.parse({ text: `${SONG}${lines}` });
  const plan = RenderPlanCompiler.compile({ score, performed: ExpansionEngine.expand(score), dependencies: [] }).plan;

  return plan.tracks.find((track) => track.id === "keys");
}

describe("MixMacroValues", () => {
  it("moves the track by its mix and send macros, with or without a mix line", () => {
    const plain = keysTrack("");
    const moved = keysTrack("macro keys.level = mix.level range=-12..6 default=-3\nmacro keys.pan = mix.pan range=-1..1 default=0.4\nmacro keys.space = send.space range=0..1 default=1\n");

    expect((moved?.gainDb ?? 0) - (plain?.gainDb ?? 0)).toBeCloseTo(-3, 5);
    expect(moved?.pan).toBeCloseTo(0.4, 5);
    expect(moved?.sends[0]?.gainDb).toBeCloseTo(0, 5);

    const roomed = keysTrack("macro keys.room = send.room range=0..1 default=0.6\n");

    expect(plain?.sends.some((send) => send.bus === "fx-room")).toBe(false);
    expect(roomed?.sends.some((send) => send.bus === "fx-room")).toBe(true);
  });

  it("adds a level macro to the fader and lets the other macros win over the mix line", () => {
    const fader = keysTrack("mix keys level=2 pan=-0.5\n");
    const both = keysTrack("mix keys level=2 pan=-0.5\nmacro keys.level = mix.level range=-12..6 default=-3\nmacro keys.pan = mix.pan range=-1..1 default=0.4\n");

    expect((both?.gainDb ?? 0) - (fader?.gainDb ?? 0)).toBeCloseTo(-3, 5);
    expect(both?.pan).toBeCloseTo(0.4, 5);
  });
});
