import { describe, expect, it } from "vitest";

import { ExpansionEngine } from "@/Domain/Music/Expansion/Models/ExpansionEngine";
import type { NoteEvent } from "@/Domain/Music/Expansion/Types/PerformedTypes";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";

const BAR_TICKS = 3840;

function chordNotes(pattern: string): NoteEvent[]
{
  const text = ["song tempo=100 key=C:major meter=4/4 seed=1 gen=1", "form A:2", "chords A: I | IV", "track p sound=synth/warm-pad role=pad", `p A chord "${pattern}"`].join("\n");
  const performed = ExpansionEngine.expand(ScoreParser.parse({ text }));

  expect(performed.diagnostics).toEqual([]);

  return performed.events.filter((event): event is NoteEvent => event.kind === "note");
}

describe("ChordClipExpander", () => {
  it("holds a strike over every following hold, not just the first", () => {
    const notes = chordNotes("1 - - - - - - -");

    expect(notes.length).toBeGreaterThan(0);

    for (const note of notes) {
      expect(note.durationTicks).toBeGreaterThanOrEqual(BAR_TICKS * 0.95);
    }
  });

  it("ends the hold at a rest", () => {
    const first = chordNotes("1 - . - 1 - - -").filter((note) => note.onsetTick < BAR_TICKS / 4);

    for (const note of first) {
      expect(note.durationTicks).toBeLessThan(BAR_TICKS * 0.4);
    }
  });
});
