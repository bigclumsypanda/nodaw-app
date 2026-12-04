import { describe, expect, it } from "vitest";

import { ExpansionEngine } from "@/Domain/Music/Expansion/Models/ExpansionEngine";
import type { ControlEvent, NoteEvent } from "@/Domain/Music/Expansion/Types/PerformedTypes";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";

function expand(lines: readonly string[], tempo = 120, form = "form A:4"): { notes: NoteEvent[]; controls: ControlEvent[] }
{
  const text = [`song tempo=${tempo} key=C:major meter=4/4 seed=1 gen=1 feel=off`, form, "chords A: I | IV | V | I", "chords B: I", ...lines].join("\n");
  const performed = ExpansionEngine.expand(ScoreParser.parse({ text }));

  expect(performed.diagnostics).toEqual([]);

  return {
    notes: performed.events.filter((event): event is NoteEvent => event.kind === "note"),
    controls: performed.events.filter((event): event is ControlEvent => event.kind === "cc"),
  };
}

const ms = (ticks: number, tempo = 120): number => (ticks / 960) * (60_000 / tempo);

describe("PhrasingPass", () => {
  it("pedals a piano with the harmony: up just before each change, down just after it", () => {
    const { controls } = expand(["track p sound=synth/e-piano role=keys", `p A chord "1 . 1 ."`]);
    const pedal = controls.filter((control) => control.controller === 64);

    expect(pedal.map((control) => control.value)).toEqual([127, 0, 127, 0, 127, 0, 127, 0]);

    for (const change of [1, 2, 3]) {
      const up = pedal[change * 2 - 1];
      const down = pedal[change * 2];

      expect(ms(change * 3840 - (up?.onsetTick ?? 0))).toBeCloseTo(20, 0);
      expect(ms((down?.onsetTick ?? 0) - change * 3840)).toBeCloseTo(30, 0);
    }
  });

  it("never pedals a bass line, a strum or drums", () => {
    const { controls } = expand([
      "track b sound=synth/pluck-bass role=bass",
      "track g sound=plaits/plucked-string role=keys",
      "track d sound=kit/acoustic role=drums",
      `b A line "1 . 5 ."`,
      `g A chord style=strum "d . u ."`,
      `d A drums "k . s ."`,
    ]);

    expect(controls.filter((control) => control.controller === 64)).toEqual([]);
  });

  it("arches a generated phrase around its dynamic, softens the last note and keeps written velocities", () => {
    const arched = expand(["track l sound=synth/saw-lead role=lead", `l A melody vibrato=0 expression=off "1 2 3 4 5 4 3 2 | 1 . . . . . . ."`]).notes;
    const soft = expand(["track l sound=synth/saw-lead role=lead", `l A melody dyn=pp vibrato=0 expression=off "1 2 3 4 5 4 3 2 | 1 . . . . . . ."`]).notes;
    const written = expand(["track l sound=synth/saw-lead role=lead", `l A notes repeat=off "c4:1/4:v90 d4:1/4:v90 e4:1/4:v90 f4:1/4:v90"`]).notes;

    expect(Math.max(...arched.slice(3, 6).map((note) => note.velocity))).toBeGreaterThan((arched[0]?.velocity ?? 0) + 8);
    expect(arched.at(-1)?.velocity ?? 0).toBeLessThan(arched[0]?.velocity ?? 0);
    expect(Math.max(...soft.map((note) => note.velocity))).toBeLessThan(55);
    expect(written.map((note) => note.velocity)).toEqual([90, 90, 90, 90]);

    const open = expand(["track l sound=synth/saw-lead role=lead", `l A notes dyn=p vibrato=0 expression=off "c4:1/4 d4:1/4 e4:1/4 f4:1/4"`]).notes;

    expect(Math.max(...open.map((note) => note.velocity))).toBeLessThan(55);
  });

  it("swells sustained parts on CC11 and brings in a delayed vibrato on long lead notes only", () => {
    const pad = expand(["track s sound=synth/string-ensemble role=pad", `s A chord "1 - - -"`]).controls.filter((control) => control.controller === 11);
    const lead = expand(["track l sound=synth/saw-lead role=lead", `l A melody "1 - - - | 2 3 4 5"`]).controls.filter((control) => control.controller === 1);
    const gaps = pad.slice(1).map((control, index) => control.onsetTick - (pad[index]?.onsetTick ?? 0));

    expect(pad.length).toBeGreaterThan(20);
    expect(Math.min(...gaps.map((gap) => ms(gap)))).toBeGreaterThanOrEqual(9.9);
    expect(ms(lead[0]?.onsetTick ?? 0)).toBeGreaterThanOrEqual(300);
    expect(lead.at(-1)).toMatchObject({ value: 0 });
    expect(lead.every((control) => control.onsetTick % 7680 <= 3840)).toBe(true);
  });

  it("never leaves the pedal down after a part shorter than the pedal timing", () => {
    const pedal = expand(["track p sound=synth/e-piano role=keys", `p A notes pedal=auto repeat=off "C4:1/256:v90"`]).controls.filter((control) => control.controller === 64);

    expect(pedal).toEqual([]);
  });

  it("returns expression to full at the end of a clip, so the next clip does not inherit a lowered level", () => {
    const controls =
      expand(["track l sound=synth/saw-lead role=lead", `l A melody expression=on shape=arch vibrato=0 "1 - - -"`, `l B melody expression=off shape=flat vibrato=0 "1 - - -"`], 120, "form A:4 B:4")
        .controls;

    const last = controls.filter((control) => control.controller === 11).at(-1);

    expect(last).toMatchObject({ onsetTick: 4 * 3840, value: 127 });
  });

  it("phrases the notes without a written velocity and keeps the ones that write one", () => {
    const notes = expand(["track l sound=synth/saw-lead role=lead", `l A notes dyn=pp shape=arch expression=off vibrato=0 repeat=off "C4:1/4:v90 D4:1/4 E4:1/4 F4:1/4"`]).notes;

    expect(notes[0]?.velocity).toBe(90);
    expect(Math.max(...notes.slice(1).map((note) => note.velocity))).toBeLessThan(45);
  });

  it("keeps every pedal change when the curves would pass the controller limit, dropping the curves whole", () => {
    const text = [
      "song tempo=120 key=C:major meter=4/4 seed=1 gen=1 feel=off",
      "form A:128",
      "chords A: I",
      "track s sound=synth/string-ensemble role=pad",
      `s A chord expression=on vibrato=1 pedal=hold "1 - - -"`,
    ].join("\n");

    const performed = ExpansionEngine.expand(ScoreParser.parse({ text }));
    const controls = performed.events.filter((event): event is ControlEvent => event.kind === "cc");

    expect(controls.filter((control) => control.controller === 64).map((control) => control.value)).toEqual([127, 0]);
    expect(controls.filter((control) => control.controller === 1 && control.value > 0)).toEqual([]);
    expect(performed.diagnostics.map((diagnostic) => diagnostic.code)).toContain("limit-exceeded");
  });
});
