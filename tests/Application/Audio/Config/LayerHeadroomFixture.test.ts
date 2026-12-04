import fs from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { RenderPlanCompiler } from "@/Application/Audio/Models/RenderPlanCompiler";
import { ExpansionEngine } from "@/Domain/Music/Expansion/Models/ExpansionEngine";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";

const FIXTURE = path.resolve(__dirname, "layer-headroom.fixture.json");

const LAYER_SCORE = `song tempo=120 key=C:major meter=4/4 seed=5 gen=1
form A:4
chords A: i | iv | i | V
track bass sound=synth/sub-bass role=bass
bass A line "c1 . c1 . c2 . c1 ."
track drums sound=drum/kit-trap role=drums
drums A "k . s . k . s ."
layer drums/soft of drums level=1 sound=drum/kit-trap
layer drums/mid of drums level=2 sound=drum/kit-trap
layer drums/full of drums level=3 sound=drum/kit-trap
drums/soft A "h*8"
drums/mid A "k . . ."
drums/full A "c*4"
`;

describe("layer headroom fixture", () => {
  it("matches every allowed combination (regenerate with UPDATE_PRESET_FIXTURE=1)", () => {
    const score = ScoreParser.parse({ text: LAYER_SCORE });
    const performed = ExpansionEngine.expand(score);

    const expected = {
      combinations: [1, 2, 3].map((intensity) => ({
        intensity,
        plan: RenderPlanCompiler.compile({ score, performed, dependencies: [], intensity }).plan,
      })),
    };

    if (process.env["UPDATE_PRESET_FIXTURE"] === "1" || !fs.existsSync(FIXTURE)) {
      fs.writeFileSync(FIXTURE, `${JSON.stringify(expected, null, 2)}\n`, "utf8");
    }

    const fixture = JSON.parse(fs.readFileSync(FIXTURE, "utf8")) as typeof expected;

    expect(fixture).toEqual(expected);
  });
});
