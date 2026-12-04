import { TAKE_LEAD, TAKE_SKETCH } from "../Config/TakeSketchConfig";
import type { TakeAnalysis } from "../Interfaces/TakeAnalysis";
import type { TakeNote } from "../Interfaces/TakeNote";
import type { TakeLead } from "../Types/TakeLead";

export class TakeLeadPicker
{
  static pick(analysis: TakeAnalysis): TakeLead | null
  {
    const sungBars = analysis.bars.filter((bar) => bar.vocals >= TAKE_SKETCH.vocalBar).length;

    if (sungBars >= TAKE_LEAD.sungBars && analysis.notes.vocals.length > 0) {
      return { notes: analysis.notes.vocals, source: "vocals", confidence: 1 };
    }

    const onsets = TakeLeadPicker.onsets(analysis.notes.other);
    const single = onsets.filter((group) => group.length === 1).length;
    const monophony = onsets.length === 0 ? 0 : single / onsets.length;

    if (onsets.length < TAKE_LEAD.minNotes || monophony < TAKE_LEAD.monophonic) {
      return null;
    }

    const top = onsets.map((group) => group.reduce((high, note) => (note.pitch > high.pitch ? note : high)));

    return { notes: top, source: "other", confidence: Math.round(monophony * 100) / 100 };
  }

  private static onsets(notes: readonly TakeNote[]): TakeNote[][]
  {
    const sorted = [...notes].sort((left, right) => left.start - right.start);
    const groups: TakeNote[][] = [];

    for (const note of sorted) {
      const group = groups.at(-1);

      if (group !== undefined && note.start - (group[0]?.start ?? note.start) <= TAKE_LEAD.sameOnsetSeconds) {
        group.push(note);
        continue;
      }

      groups.push([note]);
    }

    return groups;
  }
}
