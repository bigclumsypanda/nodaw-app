import { describe, expect, it } from "vitest";

import { ExpansionEngine } from "@/Domain/Music/Expansion/Models/ExpansionEngine";
import type { NoteEvent, PerformedScore } from "@/Domain/Music/Expansion/Types/PerformedTypes";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";

const BAR = 3840;

function drums(clip: string, bars = 2, tempo = 120): PerformedScore
{
  const text = [`song tempo=${tempo} key=C:major meter=4/4 seed=9 gen=1 feel=off`, `form A:${bars}`, "track d sound=drum/kit-trap role=drums", `d A ${clip}`].join("\n");

  return ExpansionEngine.expand(ScoreParser.parse({ text }));
}

function notes(performed: PerformedScore): NoteEvent[]
{
  return performed.events.filter((event): event is NoteEvent => event.kind === "note").sort((a, b) => a.onsetTick - b.onsetTick);
}

function mean(values: readonly number[]): number
{
  return values.reduce((sum, value) => sum + value, 0) / Math.max(1, values.length);
}

describe("DrumClipExpander", () => {
  it("names each hit's lane and plays a lane's General MIDI note by default", () => {
    const played = notes(drums(`"k s:rim s:side hh"`, 1));

    expect(played.map((note) => [note.drumLane, note.midi])).toEqual([["k", 36], ["s:rim", 40], ["s:side", 37], ["hh", 46]]);
  });

  it("plays hats and cymbals of the hats pattern as written, x as a closed hat, cymbals at the clip velocity", () => {
    const played = notes(drums(`". . . ." hats="c x r o" vel=100`, 1));

    expect(played.map((note) => note.drumLane)).toEqual(["c", "h", "r", "o"]);
    expect(played.find((note) => note.drumLane === "c")?.velocity).toBeGreaterThan(played.find((note) => note.drumLane === "h")?.velocity ?? 127);
  });

  it("chokes an open hat at the next hat and keeps a half-open hat to an 8th", () => {
    const played = notes(drums(`"o . h . hh . . ." `, 1));
    const open = played.find((note) => note.drumLane === "o");
    const half = played.find((note) => note.drumLane === "hh");
    const closed = played.find((note) => note.drumLane === "h");

    expect(open?.durationTicks).toBe((closed?.onsetTick ?? 0) - (open?.onsetTick ?? 0));
    expect(half?.durationTicks).toBe(480);
  });

  it("puts a flam's grace 15–30 ms ahead, softer, and two graces before a drag", () => {
    const flam = notes(drums(`". s= . ."`, 1));
    const drag = notes(drums(`". . s== ."`, 1));
    const msPerTick = 60_000 / 120 / 960;
    const lead = ((flam[1]?.onsetTick ?? 0) - (flam[0]?.onsetTick ?? 0)) * msPerTick;

    expect(flam).toHaveLength(2);
    expect(lead).toBeGreaterThanOrEqual(15 - msPerTick);
    expect(lead).toBeLessThanOrEqual(30 + msPerTick);
    expect(flam[0]?.velocity).toBeLessThan(flam[1]?.velocity ?? 0);
    expect(drag.map((note) => note.drumLane)).toEqual(["s", "s", "s"]);
    expect(drag[0]?.onsetTick).toBeLessThan(drag[1]?.onsetTick ?? 0);
  });

  it("adds soft ghost notes only on free 16ths off the beat", () => {
    const played = notes(drums(`"k . . . s . . . k . . . s . . ." ghost=1`, 4));
    const ghosts = played.filter((note) => note.drumLane === "s:ghost");
    const written = played.filter((note) => note.drumLane === "k" || note.drumLane === "s");

    expect(ghosts.length).toBeGreaterThan(4);
    expect(ghosts.every((note) => (note.onsetTick % BAR) % 960 !== 0)).toBe(true);
    expect(ghosts.every((ghost) => !written.some((note) => note.onsetTick === ghost.onsetTick))).toBe(true);
    expect(mean(ghosts.map((note) => note.velocity))).toBeLessThan(mean(written.map((note) => note.velocity)) * 0.5);
  });

  it("replaces the end of the last bar with a fill that rises into a crash on the next downbeat", () => {
    const performed = drums(`"k h s h k h s h" fill=last fill.size=half fill.intensity=1`, 2);
    const played = notes(performed);
    const window = played.filter((note) => note.onsetTick >= BAR + 1_920 && note.onsetTick < 2 * BAR);
    const firstHalf = window.filter((note) => note.onsetTick < BAR + 2_880);
    const secondHalf = window.filter((note) => note.onsetTick >= BAR + 2_880);
    const crash = played.find((note) => note.drumLane === "c");

    expect(window.some((note) => note.drumLane === "h")).toBe(false);
    expect(window.some((note) => note.drumLane?.startsWith("t") === true)).toBe(true);
    expect(secondHalf.length).toBeGreaterThanOrEqual(firstHalf.length);
    expect(mean(secondHalf.map((note) => note.velocity))).toBeGreaterThan(mean(firstHalf.map((note) => note.velocity)));
    expect(crash?.onsetTick).toBe(2 * BAR);
  });

  it("lists the lanes when a token names none", () => {
    const performed = drums(`"k x9"`, 1);

    expect(performed.diagnostics.find((diagnostic) => diagnostic.message.includes("x9"))?.hint).toContain("s:rim");
  });
});
