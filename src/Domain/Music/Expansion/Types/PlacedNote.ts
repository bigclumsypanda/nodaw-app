import type { ParsedNoteToken } from "./ParsedNotes";

export type PlacedNote = {
  readonly token: ParsedNoteToken;
  readonly offsetTicks: number;
  readonly durationTicks: number;
  readonly bar: number;
};
