import { DRUM_VELOCITY_KNEE } from "../Config/DrumLanes";
import { CHOKING_HATS, DRUM_RING_TICKS, HALF_OPEN_MAX_TICKS, RINGING_LANES } from "../Config/DrumPerformanceData";
import type { NoteEvent } from "../Types/PerformedTypes";

export class DrumNoteShaper
{
  static ringTicks(lane: string): number
  {
    return RINGING_LANES.includes(lane) ? DRUM_RING_TICKS.ringing : DRUM_RING_TICKS.short;
  }

  static velocity(velocity: number): number
  {
    const headroom = 127 - DRUM_VELOCITY_KNEE;

    if (velocity <= DRUM_VELOCITY_KNEE) {
      return Math.max(1, Math.round(velocity));
    }

    return Math.min(127, Math.round(DRUM_VELOCITY_KNEE + headroom * Math.tanh((velocity - DRUM_VELOCITY_KNEE) / headroom)));
  }

  static choke(notes: readonly NoteEvent[]): NoteEvent[]
  {
    const hats = notes.filter((note) => note.drumLane !== undefined && CHOKING_HATS.includes(note.drumLane)).sort((a, b) => a.onsetTick - b.onsetTick);

    return notes.map((note) => {
      if (note.drumLane !== "o" && note.drumLane !== "hh") {
        return note;
      }

      const next = hats.find((hat) => hat.onsetTick > note.onsetTick);
      const limit = note.drumLane === "hh" ? HALF_OPEN_MAX_TICKS : note.durationTicks;
      const durationTicks = Math.max(1, Math.min(note.durationTicks, limit, next === undefined ? Number.MAX_SAFE_INTEGER : next.onsetTick - note.onsetTick));

      return durationTicks === note.durationTicks ? note : { ...note, durationTicks };
    });
  }
}
