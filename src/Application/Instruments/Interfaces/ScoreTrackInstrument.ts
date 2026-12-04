import type { Instrument } from "../Types/Instrument";

export interface ScoreTrackInstrument
{
  readonly instrument: Instrument;
  readonly role: string;
}
