import fs from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { RenderPlanCompiler } from "@/Application/Audio/Models/RenderPlanCompiler";
import type { RenderPlan } from "@/Application/Audio/Types/RenderPlan";
import { ExpansionEngine } from "@/Domain/Music/Expansion/Models/ExpansionEngine";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";

const FIXTURE = path.resolve(__dirname, "control-audibility.fixture.json");

interface ControlCase
{
  readonly id: string;
  readonly control: string;
  readonly value: number | null;
  readonly plan: RenderPlan;
}

function compile(track: string, clip: string, mix: string | null): RenderPlan
{
  const text = `song tempo=120 key=C:major meter=4/4 seed=1 gen=1
form A:2
chords A: I
${track}
${clip}
${mix === null ? "" : `mix t ${mix}\n`}master target=streaming
`;

  const score = ScoreParser.parse({ text });
  const performed = ExpansionEngine.expand(score);

  return RenderPlanCompiler.compile({ score, performed, dependencies: [] }).plan;
}

const WAVETABLE_BASS = "track t sound=wavetable/digital-keys role=bass";
const BASS_LINE = `t A line "c1 . c1 . c3 . c2 ."`;
const DRUMS = "track t sound=drum/kit-trap role=drums";
const DRUM_PATTERN = `t A drums "k . . . s . . . k . . . s . . ." hats="x*8"`;
const PAD = "track t sound=synth/warm-pad role=pad";
const PAD_CHORD = `t A chord voicing=close expression=off "1 - - - 1 - - -"`;
const ACID_BASS = "track t sound=synth/acid-bass role=bass";

describe("control audibility fixture", () => {
  it("matches the compiled semantic controls (regenerate with UPDATE_PRESET_FIXTURE=1)", () => {
    const cases: ControlCase[] = [];

    const add = (id: string, control: string, value: number | null, track: string, clip: string, mix: string | null): void => {
      cases.push({ id, control, value, plan: compile(track, clip, mix) });
    };

    add("brightness-bass-dark", "brightness", 0, WAVETABLE_BASS, BASS_LINE, "brightness=0");
    add("brightness-bass-baseline", "brightness", null, WAVETABLE_BASS, BASS_LINE, null);
    add("brightness-bass-bright", "brightness", 1, WAVETABLE_BASS, BASS_LINE, "brightness=1");
    add("brightness-drums-dark", "brightness", 0, DRUMS, DRUM_PATTERN, "brightness=0");
    add("brightness-drums-bright", "brightness", 1, DRUMS, DRUM_PATTERN, "brightness=1");

    add("punch-drums-off", "punch", 0, DRUMS, DRUM_PATTERN, "punch=0");
    add("punch-drums-on", "punch", 1, DRUMS, DRUM_PATTERN, "punch=1");
    add("punch-pad-off", "punch", 0, PAD, PAD_CHORD, "punch=0");
    add("punch-pad-on", "punch", 1, PAD, PAD_CHORD, "punch=1");

    add("width-pad-off", "width", 0, PAD, PAD_CHORD, "width=0");
    add("width-pad-on", "width", 1, PAD, PAD_CHORD, "width=1");

    add("drive-bass-off", "drive", 0, ACID_BASS, BASS_LINE, "drive=0");
    add("drive-bass-on", "drive", 1, ACID_BASS, BASS_LINE, "drive=1");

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
