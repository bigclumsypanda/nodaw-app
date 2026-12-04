import { describe, expect, it } from "vitest";

import { ClipNoteEdits } from "@/Views/Models/Song/Models/ClipNoteEdits";
import type { ClipNote } from "@/Views/Models/Song/Types/ClipNote";

const NOTES: readonly ClipNote[] = [
  { id: "e1", midi: 60, onsetTick: 0, durationTicks: 240, velocity: 80, articulation: null, technique: null },
  { id: "e2", midi: 64, onsetTick: 480, durationTicks: 240, velocity: 90, articulation: "stacc", technique: "pizzicato" },
];

describe("ClipNoteEdits", () => {
  it("snaps ticks to the clip grid and never below zero", () => {
    expect(ClipNoteEdits.snap(300, 240)).toBe(240);
    expect(ClipNoteEdits.snap(360, 240)).toBe(480);
    expect(ClipNoteEdits.snap(-100, 240)).toBe(0);
  });

  it("moves, resizes and removes one note without touching the others", () => {
    const moved = ClipNoteEdits.move(NOTES, "e1", 960, 200);

    expect(moved[0]).toEqual({ ...NOTES[0], onsetTick: 960, midi: 127 });
    expect(moved[1]).toBe(NOTES[1]);

    const resized = ClipNoteEdits.resize(NOTES, "e2", 1);

    expect(resized[1]?.durationTicks).toBe(1);
    expect(ClipNoteEdits.remove(NOTES, "e1")).toEqual([NOTES[1]]);
    expect(ClipNoteEdits.setTechnique(NOTES, "e2", null)).toEqual([NOTES[0], { ...NOTES[1], technique: null }]);
  });

  it("maps to absolute score notes keeping articulation", () => {
    expect(ClipNoteEdits.toScoreNotes(NOTES)).toEqual([
      { midi: 60, onsetTick: 0, durationTicks: 240, velocity: 80, articulation: null, technique: null },
      { midi: 64, onsetTick: 480, durationTicks: 240, velocity: 90, articulation: "stacc", technique: "pizzicato" },
    ]);
  });
});
