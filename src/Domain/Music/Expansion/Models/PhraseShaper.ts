import type { NoteEvent } from "../../Expansion/Types/PerformedTypes";
import type { PhrasingSettings } from "../../Expansion/Types/PhrasingSettings";
import { ARC, CONTOUR, PHRASE_END } from "../Config/PhrasingData";
import { PhraseArc } from "./PhraseArc";

export class PhraseShaper
{
  static shape(notes: NoteEvent[], phrases: readonly number[][], settings: PhrasingSettings): void
  {
    for (const phrase of phrases) {
      const members = phrase.flatMap((index) => {
        const note = notes[index];

        return note === undefined ? [] : [{ index, note }];
      });

      if (members.length === 0) {
        continue;
      }

      const first = members[0]?.note.onsetTick ?? 0;
      const last = Math.max(...members.map((member) => member.note.onsetTick));
      const meanPitch = members.reduce((sum, member) => sum + member.note.midi, 0) / members.length;
      const shaped = settings.shape !== "flat";

      for (const { index, note } of members) {
        if (note.velocityWritten === true) {
          continue;
        }

        const t = last === first ? 0.5 : (note.onsetTick - first) / (last - first);
        const arc = shaped ? ARC.low + (ARC.high - ARC.low) * PhraseArc.at(settings.shape, t) : 1;
        const contour = shaped ? Math.max(-CONTOUR.max, Math.min(CONTOUR.max, (note.midi - meanPitch) * CONTOUR.perSemitone)) : 0;
        const ending = shaped && members.length > 1 && note.onsetTick === last;
        const velocity = note.velocity * settings.dynamics * arc * (1 + contour) * (ending ? PHRASE_END.velocity : 1);

        notes[index] = {
          ...note,
          velocity: Math.max(1, Math.min(127, Math.round(velocity))),
          ...(ending ? { durationTicks: Math.round(note.durationTicks * PHRASE_END.length), writtenDurationTicks: note.writtenDurationTicks ?? note.durationTicks } : {}),
        };
      }
    }
  }
}
