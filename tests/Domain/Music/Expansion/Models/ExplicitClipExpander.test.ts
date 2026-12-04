import { describe, expect, it } from "vitest";

import { ExplicitClipExpander } from "@/Domain/Music/Expansion/Models/ExplicitClipExpander";
import type { ClipExpandInput } from "@/Domain/Music/Expansion/Types/ClipExpansion";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";

function input(pattern: string, bars: number, budget: number): ClipExpandInput
{
  const score = ScoreParser.parse({ text: `song tempo=120 key=C:major meter=4/4 seed=1 gen=1\nform A:1\ntrack lead sound=x role=lead\nlead A notes "${pattern}"\n` });
  const clip = score.clips[0];

  if (clip === undefined) {
    throw new Error("The fixture has no clip.");
  }

  return {
    clip,
    track: "lead",
    role: "lead",
    songFeel: { name: null, amount: 0 },
    section: "A",
    occurrence: 1,
    variant: null,
    startTick: 0,
    barTicks: 3840,
    bars,
    harmonies: [{ symbol: "N.C.", chord: null, noChord: true, composition: null }],
    tonicPc: 0,
    mode: "major",
    degreesMajor: false,
    swing: 0,
    meterNum: 4,
    tempo: 120,
    namespace: "lead/A/1",
    fillEvery: null,
    previousVoicing: null,
    eventIdStart: 0,
    eventBudget: { remaining: budget },
  };
}

describe("ExplicitClipExpander", () => {
  it("stops a repeated notes clip at the event budget without placing every pass first", () => {
    const out = ExplicitClipExpander.expand(input("C4:1/4 D4:1/4", 1_000_000_000, 5));

    expect(out.notes.map((note) => [note.onsetTick, note.midi])).toEqual([[0, 60], [960, 62], [3840, 60], [4800, 62], [7680, 60]]);
  });
});
