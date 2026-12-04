import type { ScoreNote } from "@/Domain/Transactions/Types/ScoreCommand";

import type { ClipNote } from "../Types/ClipNote";

export class ClipNoteEdits
{
  static snap(tick: number, stepTicks: number): number
  {
    return Math.max(0, Math.round(tick / Math.max(1, stepTicks)) * stepTicks);
  }

  static add(notes: readonly ClipNote[], note: Omit<ClipNote, "id">, id: string): readonly ClipNote[]
  {
    return [...notes, { ...note, id }];
  }

  static move(notes: readonly ClipNote[], id: string, onsetTick: number, midi: number): readonly ClipNote[]
  {
    const clampedMidi = Math.max(0, Math.min(127, midi));

    return notes.map((note) => (note.id === id ? { ...note, onsetTick: Math.max(0, onsetTick), midi: clampedMidi } : note));
  }

  static resize(notes: readonly ClipNote[], id: string, durationTicks: number): readonly ClipNote[]
  {
    return notes.map((note) => (note.id === id ? { ...note, durationTicks: Math.max(1, durationTicks) } : note));
  }

  static setTechnique(notes: readonly ClipNote[], id: string, technique: string | null): readonly ClipNote[]
  {
    return notes.map((note) => (note.id === id ? { ...note, technique } : note));
  }

  static remove(notes: readonly ClipNote[], id: string): readonly ClipNote[]
  {
    return notes.filter((note) => note.id !== id);
  }

  static toScoreNotes(notes: readonly ClipNote[]): readonly ScoreNote[]
  {
    return notes.map((note) => ({
      midi: note.midi,
      onsetTick: note.onsetTick,
      durationTicks: note.durationTicks,
      velocity: note.velocity,
      articulation: note.articulation,
      technique: note.technique,
    }));
  }
}
