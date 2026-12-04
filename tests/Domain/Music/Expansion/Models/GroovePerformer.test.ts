import { describe, expect, it } from "vitest";

import { ExpansionEngine } from "@/Domain/Music/Expansion/Models/ExpansionEngine";
import { GrooveLibrary } from "@/Domain/Music/Expansion/Models/GrooveLibrary";
import type { NoteEvent, PerformedScore } from "@/Domain/Music/Expansion/Types/PerformedTypes";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import { ScorePrinter } from "@/Domain/Music/Score/Models/ScorePrinter";

const BAR = 3840;
const SIXTEENTH = 240;

function expand(header: string, lines: readonly string[], bars = 8, meter = "4/4"): PerformedScore
{
  const text = [`song tempo=100 key=C:major meter=${meter} seed=5 gen=1 ${header}`, `form A:${bars}`, "chords A: I | IV | V | I", ...lines].join("\n");

  return ExpansionEngine.expand(ScoreParser.parse({ text }));
}

function notesOf(performed: PerformedScore, track: string): NoteEvent[]
{
  return performed.events.filter((event): event is NoteEvent => event.kind === "note" && event.source.track === track);
}

function offset(note: NoteEvent): number
{
  return note.onsetTick - Math.round(note.onsetTick / SIXTEENTH) * SIXTEENTH;
}

function velocityByPosition(notes: readonly NoteEvent[], barTicks: number): Map<number, number>
{
  const positions = new Map<number, number[]>();

  for (const note of notes) {
    const position = note.onsetTick % barTicks;

    positions.set(position, [...(positions.get(position) ?? []), note.velocity]);
  }

  return new Map([...positions].map(([position, velocities]) => [position, mean(velocities)]));
}

function mean(values: readonly number[]): number
{
  return values.reduce((sum, value) => sum + value, 0) / Math.max(1, values.length);
}

describe("GroovePerformer", () => {
  it("accents on-beat hats over off-beat hats by default, and feel=off removes the accent", () => {
    const hats = (header: string) => notesOf(expand(header, ["track d sound=drum/kit-trap role=drums", `d A "h h h h h h h h"`]), "d");
    const onBeat = (notes: NoteEvent[]) => mean(notes.filter((note) => (note.onsetTick % 960) < 120).map((note) => note.velocity));
    const offBeat = (notes: NoteEvent[]) => mean(notes.filter((note) => (note.onsetTick % 960) >= 120).map((note) => note.velocity));
    const plain = hats("feel=off");

    expect(onBeat(hats(""))).toBeGreaterThan(offBeat(hats("")) + 4);
    expect(onBeat(plain)).toBe(offBeat(plain));
  });

  it("shares one slow drift per bar across a part and keeps chord voices together", () => {
    const performed = expand("feel=off", ["track d sound=drum/kit-trap role=drums", `d A humanize=1 "k h s h k h s h"`, "track c sound=synth/e-piano role=keys", 'c A chord humanize=1 "1 . 1 ."'], 16);
    const drums = notesOf(performed, "d");
    const byBar = new Map<number, number[]>();

    for (const note of drums) {
      const bar = Math.floor((note.onsetTick + SIXTEENTH) / BAR);

      byBar.set(bar, [...(byBar.get(bar) ?? []), offset(note)]);
    }

    const barMeans = [...byBar.values()].map(mean);
    const withinBar = mean([...byBar.values()].flatMap((offsets) => offsets.map((value) => Math.abs(value - mean(offsets)))));
    const betweenBars = mean(barMeans.map((value) => Math.abs(value - mean(barMeans))));

    expect(betweenBars).toBeGreaterThan(withinBar);

    const strikes = new Map<number, number[]>();

    for (const note of notesOf(performed, "c")) {
      const strike = Math.round(note.onsetTick / 960);

      strikes.set(strike, [...(strikes.get(strike) ?? []), note.onsetTick]);
    }

    for (const onsets of strikes.values()) {
      expect(Math.max(...onsets) - Math.min(...onsets)).toBeLessThanOrEqual(6);
    }
  });

  it("plays a fitted feel's lane offsets, keeps the bass behind the kick and pads on the grid", () => {
    const performed = expand("feel=laidback feel.amount=1", [
      "track d sound=drum/kit-trap role=drums",
      `d A "k . . . s . . . k . . . s . . ."`,
      "track b sound=synth/sub-bass role=bass",
      `b A line "c1 . . . c1 . . ."`,
      "track p sound=synth/warm-pad role=pad",
      'p A chord "1"',
    ]);

    const shape = GrooveLibrary.template("laidback");
    const snare = notesOf(performed, "d").filter((note) => note.midi === 38);
    const kick = notesOf(performed, "d").filter((note) => note.midi === 36);

    expect(shape).not.toBeNull();
    expect(snare.map(offset)).toContain(Math.round((shape?.lanes.snare?.offsets[4] ?? 0) * SIXTEENTH));
    expect(mean(notesOf(performed, "b").map(offset))).toBeGreaterThan(mean(kick.map(offset)));
    expect(notesOf(performed, "p").map(offset)).toEqual(notesOf(performed, "p").map(() => 0));
  });

  it("names unknown feels and keeps the header feel through print and parse", () => {
    const performed = expand("feel=bossa", ["track d sound=drum/kit-trap role=drums", `d A feel=nope "k"`]);
    const printed = ScorePrinter.print({ score: ScoreParser.parse({ text: "song tempo=100 key=C:major meter=4/4 seed=1 gen=1 feel=funk feel.amount=0.6\nform A:1" }) });

    expect(performed.diagnostics.map((diagnostic) => diagnostic.message).filter((message) => message.startsWith("Unknown feel"))).toEqual([
      "Unknown feel `bossa`; the part plays straight.",
      "Unknown feel `nope`; the part plays straight.",
    ]);

    expect(printed).toContain("feel=funk feel.amount=0.6");
  });

  it("accents 3/4 and 6/8 from the meter and keeps template timing to 4/4", () => {
    const hats = (meter: string) => notesOf(expand("feel=laidback feel.amount=1", ["track d sound=drum/kit-trap role=drums", `d A "h h h h h h"`], 4, meter), "d");
    const waltz = velocityByPosition(hats("3/4"), 2880);
    const jig = velocityByPosition(hats("6/8"), 2880);

    expect(hats("3/4").map((note) => note.onsetTick % 480)).toEqual(hats("3/4").map(() => 0));
    expect(Math.max(...waltz.values())).toBe(waltz.get(0));
    expect(waltz.get(960)).toBe(waltz.get(1920));
    expect(waltz.get(960)).toBeGreaterThan(waltz.get(480) ?? 0);
    expect(jig.get(0)).toBeGreaterThan(jig.get(1440) ?? 0);
    expect(jig.get(1440)).toBeGreaterThan(Math.max(jig.get(480) ?? 0, jig.get(960) ?? 0, jig.get(1920) ?? 0));
  });

  it("ignores swing= under a swing feel and says so", () => {
    const part = ["track k sound=synth/e-piano role=keys", 'k A chord "1 1 1 1 1 1 1 1"'];
    const both = expand("swing=0.6 feel=swing8", part);
    const feelOnly = expand("feel=swing8", part);

    expect(notesOf(both, "k").map((note) => note.onsetTick)).toEqual(notesOf(feelOnly, "k").map((note) => note.onsetTick));
    expect(both.diagnostics.map((diagnostic) => diagnostic.message)).toContain("`swing=` is ignored under `feel=swing8`.");
    expect(feelOnly.diagnostics.some((diagnostic) => diagnostic.message.includes("swing="))).toBe(false);
  });
});
