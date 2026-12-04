import type { ClipExpandInput } from "../../Expansion/Types/ClipExpansion";
import type { NoteEvent } from "../../Expansion/Types/PerformedTypes";
import { MAX_PHRASE_BARS, PHRASE_GAP_BARS } from "../Config/PhrasingData";

export class PhraseSplitter
{
  static split(notes: readonly NoteEvent[], input: ClipExpandInput, bars: number | null): number[][]
  {
    const order = notes.map((_, index) => index).sort((left, right) => (notes[left]?.onsetTick ?? 0) - (notes[right]?.onsetTick ?? 0));
    const barOf = (tick: number): number => Math.floor((tick - input.startTick) / Math.max(1, input.barTicks));
    const phrases: number[][] = [];
    let current: number[] = [];
    let phraseBar = 0;
    let lastOnset = Number.NEGATIVE_INFINITY;
    let lastEnd = Number.NEGATIVE_INFINITY;

    for (const index of order) {
      const note = notes[index];

      if (note === undefined) {
        continue;
      }

      const bar = barOf(note.onsetTick);
      const together = note.onsetTick === lastOnset;
      const breaks = bars === null ? note.onsetTick - lastEnd >= PHRASE_GAP_BARS * input.barTicks || bar - phraseBar >= MAX_PHRASE_BARS : Math.floor(bar / bars) !== Math.floor(phraseBar / bars);

      if (current.length > 0 && !together && breaks) {
        phrases.push(current);
        current = [];
      }

      if (current.length === 0) {
        phraseBar = bar;
      }

      current.push(index);
      lastOnset = note.onsetTick;
      lastEnd = Math.max(lastEnd, note.onsetTick + note.durationTicks);
    }

    if (current.length > 0) {
      phrases.push(current);
    }

    return phrases;
  }
}
