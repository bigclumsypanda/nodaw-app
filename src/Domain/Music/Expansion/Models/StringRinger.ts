import type { NoteEvent } from "../../Expansion/Types/PerformedTypes";
import { MidiPitch } from "../../Theory/Models/MidiPitch";

export class StringRinger
{
  private readonly ringing = new Map<number, number>();

  private readonly notes: NoteEvent[];

  constructor(notes: NoteEvent[])
  {
    this.notes = notes;
  }

  strike(string: number, index: number): void
  {
    const note = this.notes[index];

    if (note !== undefined) {
      this.stop(string, note.onsetTick);
      this.ringing.set(string, index);
    }
  }

  stop(string: number, tick: number): void
  {
    const index = this.ringing.get(string);
    const note = index === undefined ? undefined : this.notes[index];

    this.ringing.delete(string);

    if (index !== undefined && note !== undefined && note.onsetTick + note.durationTicks > tick) {
      this.notes[index] = { ...note, durationTicks: Math.max(1, tick - note.onsetTick) };
    }
  }

  damp(tick: number): void
  {
    for (const string of [...this.ringing.keys()]) {
      this.stop(string, tick);
    }
  }

  keepChordTones(pitchClasses: ReadonlySet<number>, tick: number): void
  {
    for (const [string, index] of [...this.ringing]) {
      const note = this.notes[index];

      if (note === undefined || !pitchClasses.has(MidiPitch.pc(note.midi))) {
        this.stop(string, tick);
      }
    }
  }
}
