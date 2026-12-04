import { LEGATO_CONNECT_TOLERANCE_SECONDS, PLAN_SAMPLE_RATE } from "@/Application/Audio/Config/AudioPlanConfig";
import type { PlacedNote } from "@/Application/Audio/Interfaces/PlacedNote";
import { LEGATO_OVERLAP_SECONDS } from "@/Domain/Music/Expansion/Config/ArticulationShapes";

export class TrackNoteTiming
{
  static connect(notes: PlacedNote[]): void
  {
    const connecting = notes.filter((note) => note.event.articulation === "legato" || note.event.glide);

    if (connecting.length === 0) {
      return;
    }

    const tolerance = Math.round(LEGATO_CONNECT_TOLERANCE_SECONDS * PLAN_SAMPLE_RATE);
    const overlap = Math.round(LEGATO_OVERLAP_SECONDS * PLAN_SAMPLE_RATE);
    const byEnd = [...notes].sort((left, right) => left.writtenEndFrame - right.writtenEndFrame);

    for (const note of connecting) {
      for (let index = TrackNoteTiming.firstEndingAtOrAfter(byEnd, note.onFrame - tolerance); index < byEnd.length; index += 1) {
        const previous = byEnd[index];

        if (previous === undefined || previous.writtenEndFrame > note.onFrame + tolerance) {
          break;
        }

        if (previous.onFrame < note.onFrame) {
          previous.offFrame = Math.max(previous.offFrame, note.onFrame + overlap);
        }
      }
    }
  }

  // A held note releases at its pitch's next onset: a sampler would pair note-offs with the wrong voice.
  static releaseRepeats(notes: readonly PlacedNote[]): void
  {
    const byPitch = new Map<number, PlacedNote[]>();

    for (const note of notes) {
      const pitch = Math.max(0, Math.min(127, Math.round(note.event.midi)));
      const group = byPitch.get(pitch);

      if (group === undefined) {
        byPitch.set(pitch, [note]);
      } else {
        group.push(note);
      }
    }

    for (const group of byPitch.values()) {
      group.sort((left, right) => left.onFrame - right.onFrame);

      for (let index = 1; index < group.length; index += 1) {
        const previous = group[index - 1];
        const next = group[index];

        if (previous !== undefined && next !== undefined && previous.offFrame > next.onFrame) {
          previous.offFrame = Math.max(previous.onFrame + 1, next.onFrame);
        }
      }
    }
  }

  private static firstEndingAtOrAfter(byEnd: readonly PlacedNote[], frame: number): number
  {
    let low = 0;
    let high = byEnd.length;

    while (low < high) {
      const middle = (low + high) >> 1;

      const end = byEnd[middle]?.writtenEndFrame ?? Number.POSITIVE_INFINITY;

      if (end < frame) {
        low = middle + 1;
      } else {
        high = middle;
      }
    }

    return low;
  }
}
