import { describe, expect, it } from "vitest";

import { ExpansionEngine } from "@/Domain/Music/Expansion/Models/ExpansionEngine";
import type { NoteEvent } from "@/Domain/Music/Expansion/Types/PerformedTypes";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import { MidiPitch } from "@/Domain/Music/Theory/Models/MidiPitch";

function bass(clip: string, chords: string): NoteEvent[]
{
  const text = ["song tempo=120 key=C:major meter=4/4 seed=3 gen=1", "form A:4", `chords A: ${chords}`, "track b sound=synth/pluck-bass role=bass", `b A line feel.amount=0 ${clip}`].join("\n");
  const performed = ExpansionEngine.expand(ScoreParser.parse({ text }));

  expect(performed.diagnostics).toEqual([]);

  return performed.events.filter((event): event is NoteEvent => event.kind === "note");
}

describe("BassIdiomExpander", () => {
  it("walks quarter notes from the root and approaches every new root by a half step", () => {
    const notes = bass("style=walking ghost=0", "C | Am | F | G");

    expect(notes).toHaveLength(16);

    for (const bar of [1, 2, 3]) {
      const target = notes[bar * 4];
      const approach = notes[bar * 4 - 1];

      expect(MidiPitch.pc(target?.midi ?? 0)).toBe([0, 9, 5, 7][bar]);
      expect(Math.abs((approach?.midi ?? 0) - (target?.midi ?? 0))).toBe(1);
    }
  });

  it("plays from the lowest open string of the tuning: B0 on a five-string, D1 on a drop tuning", () => {
    const root = (chords: string, tuning: string): number => bass(`style=root8 approach=0 ghost=0 tuning=${tuning}`, chords)[0]?.midi ?? 0;

    expect(root("B", "bass-5")).toBe(23);
    expect(root("C", "bass-5")).toBe(24);
    expect(root("D", "bass-5")).toBe(26);
    expect(root("D", "d1-a1-d2-g2")).toBe(26);
    expect(root("B", "bass")).toBe(35);
  });

  it("drives root eighths in the bass register, turns off-beats into dead notes and slides into new chords", () => {
    const plain = bass("style=root8 approach=0 ghost=0", "C | G");
    const dead = bass("style=root8 approach=0 ghost=1", "C | G");
    const slid = bass("style=octave approach=0 ghost=0 slide=1", "C | G");

    expect(plain.slice(0, 8).every((note) => note.midi === 36)).toBe(true);
    expect(Math.min(...plain.map((note) => note.midi))).toBeGreaterThanOrEqual(28);
    expect(dead.filter((note) => note.articulation === "mute")).toHaveLength(16);
    expect(slid.filter((note) => note.technique === "slide").map((note) => note.onsetTick)).toEqual([3840, 7680, 11520]);
  });
});
