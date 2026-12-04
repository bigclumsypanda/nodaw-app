import fs from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { RenderPlanCompiler } from "@/Application/Audio/Models/RenderPlanCompiler";
import { ExpansionEngine } from "@/Domain/Music/Expansion/Models/ExpansionEngine";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";

const FIXTURE = path.resolve(__dirname, "phrasing.fixture.json");

function plan(params: string): unknown
{
  const text = [
    "song tempo=90 key=C:major meter=4/4 seed=1 gen=1 feel=off",
    "form A:4",
    "chords A: I | IV | V | I",
    "track strings sound=synth/string-ensemble role=pad",
    `strings A melody ${params} "1 - - - | 4 - - - | 5 - - - | 3 - - -"`,
  ].join("\n");

  const score = ScoreParser.parse({ text });

  return RenderPlanCompiler.compile({ score, performed: ExpansionEngine.expand(score), dependencies: [] }).plan;
}

describe("phrasing fixture", () => {
  it("matches the compiled string phrase (regenerate with UPDATE_PHRASING_FIXTURE=1)", () => {
    const expected = { barsSeconds: (4 * 60) / 90, arch: plan("shape=arch"), flat: plan("shape=flat expression=off") };

    if (process.env["UPDATE_PHRASING_FIXTURE"] === "1" || !fs.existsSync(FIXTURE)) {
      fs.writeFileSync(FIXTURE, `${JSON.stringify(expected, null, 2)}\n`, "utf8");
    }

    expect(JSON.parse(fs.readFileSync(FIXTURE, "utf8"))).toEqual(expected);
  });
});
