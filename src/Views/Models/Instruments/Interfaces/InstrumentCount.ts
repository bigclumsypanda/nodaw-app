import type { Instrument } from "@/Application/Instruments/Types/Instrument";

export interface InstrumentCount
{
  readonly instrument: Instrument;
  readonly role: string;
  readonly count: number;
}
