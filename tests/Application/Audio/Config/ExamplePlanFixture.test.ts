import fs from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { LoopRangeResolver } from "@/Application/Audio/Models/LoopRangeResolver";
import { RenderPlanCompiler } from "@/Application/Audio/Models/RenderPlanCompiler";
import { ExpansionEngine } from "@/Domain/Music/Expansion/Models/ExpansionEngine";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import { EXAMPLE_SCORE } from "@test/ScoreFixtures";

const FIXTURE = path.resolve(__dirname, "example-plan.fixture.json");

const CALIBRATION_SCORE = `${EXAMPLE_SCORE}macro drums.punch = drum.kickDecay range=0..1 default=0
`;

describe("example plan fixture", () => {
  it("matches the compiled P-4 example (regenerate with UPDATE_EXAMPLE_FIXTURE=1)", () => {
    const score = ScoreParser.parse({ text: CALIBRATION_SCORE });
    const performed = ExpansionEngine.expand(score);
    const compiled = RenderPlanCompiler.compile({ score, performed, dependencies: [] });
    const loop = LoopRangeResolver.resolve(score, performed, { section: "A", occurrence: 1 });

    if (loop === null) {
      throw new Error("the example's A section must resolve to a loop range");
    }

    const expected = {
      plan: compiled.plan,
      loop: { fromFrame: loop.startFrame, periodFrames: loop.endFrame - loop.startFrame },
    };

    if (process.env["UPDATE_EXAMPLE_FIXTURE"] === "1" || !fs.existsSync(FIXTURE)) {
      fs.writeFileSync(FIXTURE, `${JSON.stringify(expected, null, 2)}\n`, "utf8");
    }

    const fixture = JSON.parse(fs.readFileSync(FIXTURE, "utf8")) as typeof expected;

    expect(fixture).toEqual(expected);
  });
});
