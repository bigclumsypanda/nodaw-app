import { TAKE_SKETCH } from "../Config/TakeSketchConfig";
import type { TakeNote } from "../Interfaces/TakeNote";
import type { TakeBarGrid } from "./TakeBarGrid";
import { TakePitchSpeller } from "./TakePitchSpeller";

export class TakeLineWriter
{
  static clip(
    notes: readonly TakeNote[],
    grid: TakeBarGrid,
    range: { readonly from: number; readonly to: number },
    key: { readonly tonic: number; readonly mode: string },
  ): { readonly pattern: string; readonly octave: number } | null
  {
    const inside = notes.filter((note) => {
      const bar = grid.barOf(note.start);

      return bar >= range.from && bar < range.to;
    });

    if (inside.length === 0) {
      return null;
    }

    const octave = TakePitchSpeller.clipOctave(inside.map((note) => note.pitch), key.tonic);
    const bars = Array.from({ length: range.to - range.from }, () => new Array<string>(grid.stepsPerBar).fill("."));

    for (const note of [...inside].sort((left, right) => left.start - right.start)) {
      TakeLineWriter.place(bars, grid, range.from, note, { tonic: key.tonic, mode: key.mode, octave });
    }

    const texts = bars.map((steps) => steps.join(" "));
    const loop = [1, 2, 4].find((size) => texts.length > size && texts.every((text, index) => text === texts[index % size]));
    const kept = loop === undefined ? texts.slice(0, TAKE_SKETCH.maxLineBars) : texts.slice(0, loop);

    return { pattern: kept.join(" | "), octave };
  }

  private static place(bars: string[][], grid: TakeBarGrid, from: number, note: TakeNote, pitch: { readonly tonic: number; readonly mode: string; readonly octave: number }): void
  {
    const bar = grid.barOf(note.start) - from;
    const steps = bars[bar];

    if (steps === undefined) {
      return;
    }

    const step = grid.stepOf(bar + from, note.start);
    const length = (note.end - note.start) / Math.max(1e-6, grid.stepSeconds(bar + from));

    if (length < TAKE_SKETCH.minNoteSteps) {
      return;
    }

    steps[step] = TakePitchSpeller.degree(note.pitch, pitch.tonic, pitch.mode, pitch.octave);

    for (let held = 1; held < Math.round(length); held += 1) {
      const target = bars[bar + Math.floor((step + held) / grid.stepsPerBar)];
      const index = (step + held) % grid.stepsPerBar;

      if (target === undefined || target[index] !== ".") {
        break;
      }

      target[index] = "-";
    }
  }
}
