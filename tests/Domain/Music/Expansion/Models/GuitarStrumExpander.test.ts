import { describe, expect, it } from "vitest";

import { ExpansionEngine } from "@/Domain/Music/Expansion/Models/ExpansionEngine";
import type { NoteEvent } from "@/Domain/Music/Expansion/Types/PerformedTypes";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";

function strum(clip: string, chords = "C"): NoteEvent[]
{
  const text = ["song tempo=100 key=C:major meter=4/4 seed=1 gen=1", "form A:1", `chords A: ${chords}`, "track g sound=plaits/plucked-string role=keys", `g A chord style=strum feel.amount=0 ${clip}`]
    .join("\n");

  const performed = ExpansionEngine.expand(ScoreParser.parse({ text }));

  expect(performed.diagnostics).toEqual([]);

  return performed.events.filter((event): event is NoteEvent => event.kind === "note");
}

const ms = (ticks: number): number => (ticks / 960) * (60_000 / 100);

describe("GuitarStrumExpander", () => {
  it("sweeps a downstroke low to high over the whole shape and an upstroke high to low over the top strings", () => {
    const notes = strum(`"d . u ."`);
    const down = notes.filter((note) => note.onsetTick < 960);
    const up = notes.filter((note) => note.onsetTick >= 1920);

    expect(down.map((note) => note.midi)).toEqual([48, 52, 55, 60, 64]);
    expect(down.map((note) => note.onsetTick)).toEqual([...down.map((note) => note.onsetTick)].sort((a, b) => a - b));
    expect(up.map((note) => note.midi)).toEqual([64, 60, 55, 52]);
    expect(up[0]?.velocity ?? 0).toBeLessThan(down[0]?.velocity ?? 0);

    const spread = (stroke: NoteEvent[]): number => ms((stroke.at(-1)?.onsetTick ?? 0) - (stroke[0]?.onsetTick ?? 0));

    expect(spread(down)).toBeGreaterThanOrEqual(8);
    expect(spread(down)).toBeLessThanOrEqual(25);
    expect(spread(up)).toBeLessThan(spread(down));
    expect(strum(`strum.speed=1 "d . . ."`).at(-1)?.onsetTick).toBeLessThan(strum(`strum.speed=0 "d . . ."`).at(-1)?.onsetTick ?? 0);
  });

  it("lets strings ring into the next stroke and damps them on a rest or a muted chuck", () => {
    const notes = strum(`"d u . x"`);
    const low = notes.find((note) => note.midi === 48);
    const muted = notes.filter((note) => note.articulation === "mute");

    expect((low?.onsetTick ?? 0) + (low?.durationTicks ?? 0)).toBe(1920);
    expect(muted).toHaveLength(5);
    expect(Math.max(...muted.map((note) => ms(note.durationTicks)))).toBeLessThan(150);
  });
});
