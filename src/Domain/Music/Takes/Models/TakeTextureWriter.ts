import { TAKE_TEXTURE } from "../Config/TakeSketchConfig";
import type { TakeNote } from "../Interfaces/TakeNote";
import type { TakeBarGrid } from "./TakeBarGrid";

export class TakeTextureWriter
{
  static clip(notes: readonly TakeNote[], grid: TakeBarGrid, from: number, to: number): { readonly kind: string; readonly params: string; readonly pattern: string; readonly hint: string } | null
  {
    const inside = notes.filter((note) => {
      const bar = grid.barOf(note.start);

      return bar >= from && bar < to;
    });

    if (inside.length === 0) {
      return null;
    }

    const bars = Math.max(1, to - from);
    const onsetSteps = new Map<string, number>();

    for (const note of inside) {
      const bar = grid.barOf(note.start);
      const key = `${bar}:${grid.stepOf(bar, note.start)}`;

      onsetSteps.set(key, (onsetSteps.get(key) ?? 0) + 1);
    }

    const held = inside.reduce((sum, note) => sum + (note.end - note.start) / Math.max(1e-6, grid.stepSeconds(grid.barOf(note.start))), 0) / inside.length;
    const perOnset = inside.length / Math.max(1, onsetSteps.size);
    const onsetsPerBar = onsetSteps.size / bars;

    if (held >= TAKE_TEXTURE.sustainedSteps && onsetsPerBar <= 4) {
      return { kind: "chord", params: "voicing=spread", pattern: TakeTextureWriter.sustained(grid.stepsPerBar), hint: "sustained chords" };
    }

    if (perOnset >= TAKE_TEXTURE.chordNotes) {
      return { kind: "chord", params: "style=strum", pattern: TakeTextureWriter.strum(onsetSteps, grid, from), hint: "strummed or stabbed chords" };
    }

    const rate = onsetsPerBar >= TAKE_TEXTURE.busyOnsets * 2 ? "1/16" : "1/8";

    return { kind: "arp", params: `rate=${rate} direction=up`, pattern: "", hint: onsetsPerBar >= TAKE_TEXTURE.busyOnsets ? "busy single notes (arpeggio or riff)" : "sparse single notes" };
  }

  private static sustained(steps: number): string
  {
    const eighths = Math.max(1, Math.round(steps / 2));

    return ["1", ...new Array<string>(eighths - 1).fill("-")].join(" ");
  }

  private static strum(onsets: ReadonlyMap<string, number>, grid: TakeBarGrid, from: number): string
  {
    const eighths = Math.max(1, Math.round(grid.stepsPerBar / 2));
    const slots = new Array<string>(eighths).fill(".");

    for (const key of onsets.keys()) {
      const [bar, step] = key.split(":").map(Number);

      if (bar !== from || step === undefined) {
        continue;
      }

      const slot = Math.min(eighths - 1, Math.floor(step / 2));

      slots[slot] = slot % 2 === 0 ? "d" : "u";
    }

    return slots.join(" ");
  }
}
