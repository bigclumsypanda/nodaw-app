import fs from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { RenderPlanCompiler } from "@/Application/Audio/Models/RenderPlanCompiler";
import type { RenderPlan } from "@/Application/Audio/Types/RenderPlan";
import { ExpansionEngine } from "@/Domain/Music/Expansion/Models/ExpansionEngine";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";

const FIXTURE = path.resolve(__dirname, "semantic-reach.fixture.json");

const SHORT_NOTE = "1 . . . . . . . | . . . . . . . .";

interface ReachCase
{
  readonly id: string;
  readonly plan: RenderPlan;
}

function compile(mix: string | null, master: string, pattern = "1 - - - 1 - - -"): RenderPlan
{
  const text = `song tempo=120 key=C:major meter=4/4 seed=1 gen=1
form A:2
chords A: I
track t sound=synth/pluck-synth role=keys
t A melody "${pattern}"
${mix === null ? "" : `mix t ${mix}\n`}${master}
`;

  const score = ScoreParser.parse({ text });
  const performed = ExpansionEngine.expand(score);

  return RenderPlanCompiler.compile({ score, performed, dependencies: [] }).plan;
}

describe("semantic reach fixture", () => {
  it("matches the compiled echo and reverb selections (regenerate with UPDATE_PRESET_FIXTURE=1)", () => {
    const cases: ReachCase[] = [
      { id: "echo-off", plan: compile("space=0.6", "master target=streaming") },
      { id: "echo-on", plan: compile("space=0.6 echo=1", "master target=streaming") },
      { id: "reverb-default", plan: compile("space=0.8", "master target=streaming") },
      { id: "reverb-fdn", plan: compile("space=0.8", "master target=streaming reverb=fdn room=0.7") },
      { id: "reverb-galactic", plan: compile("space=0.8", "master target=streaming reverb=galactic") },
      { id: "room-off", plan: compile("space=0", "master target=streaming", SHORT_NOTE) },
      { id: "room-on", plan: compile("space=0 room=1", "master target=streaming", SHORT_NOTE) },
      { id: "tail-on", plan: compile("space=1", "master target=streaming", SHORT_NOTE) },
    ];

    const expected = { cases };

    if (process.env["UPDATE_PRESET_FIXTURE"] === "1" || !fs.existsSync(FIXTURE)) {
      fs.writeFileSync(FIXTURE, `${JSON.stringify(expected, null, 2)}\n`, "utf8");
    }

    const fixture = JSON.parse(fs.readFileSync(FIXTURE, "utf8")) as typeof expected;

    expect(fixture.cases.map((entry) => entry.id)).toEqual(cases.map((entry) => entry.id));

    for (const [index, entry] of fixture.cases.entries()) {
      expect(entry.plan, entry.id).toEqual(cases[index]?.plan);
    }
  });
});
