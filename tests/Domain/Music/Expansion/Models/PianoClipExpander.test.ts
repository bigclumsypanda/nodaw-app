import { describe, expect, it } from "vitest";

import { ExpansionEngine } from "@/Domain/Music/Expansion/Models/ExpansionEngine";
import type { NoteEvent } from "@/Domain/Music/Expansion/Types/PerformedTypes";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";

function piano(clip: string): NoteEvent[]
{
  const text = ["song tempo=100 key=C:major meter=4/4 seed=1 gen=1", "form A:1", "chords A: C/E", "track p sound=synth/e-piano role=keys", `p A chord style=piano feel.amount=0 ${clip}`].join("\n");
  const performed = ExpansionEngine.expand(ScoreParser.parse({ text }));

  expect(performed.diagnostics).toEqual([]);

  return performed.events.filter((event): event is NoteEvent => event.kind === "note");
}

describe("PianoClipExpander", () => {
  it("splits the hands: the left hand on the bass note, the right hand voiced from G3 up with the top voice sung out", () => {
    const notes = piano(`lh=broken "1 . 1 ."`);
    const left = notes.filter((note) => note.midi < 55);
    const right = notes.filter((note) => note.midi >= 55 && note.onsetTick === 0);

    expect(left.map((note) => note.midi)).toEqual([40, 47, 52, 47]);
    expect(right.map((note) => note.midi)).toEqual([60, 64, 67]);
    expect(right.at(-1)?.velocity ?? 0).toBeGreaterThan(right[0]?.velocity ?? 0);
  });

  it("rolls the right hand low to high within 20–60 ms", () => {
    const right = piano(`lh=root roll=1 "1 . . ."`).filter((note) => note.midi >= 55);
    const spreadMs = (((right.at(-1)?.onsetTick ?? 0) - (right[0]?.onsetTick ?? 0)) / 960) * 600;

    expect(spreadMs).toBeCloseTo(60, 0);
  });

  it("moves both hands by oct", () => {
    const pitches = (clip: string): number[] => piano(clip).map((note) => note.midi);
    const lower = pitches(`lh=octave oct=-1 "1 . . ."`);

    expect(lower).toEqual(pitches(`lh=octave "1 . . ."`).map((midi) => midi - 12));
  });
});
