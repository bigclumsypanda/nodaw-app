import type { Instrument } from "@/Application/Instruments/Types/Instrument";
import type { InstrumentFamily } from "@/Application/Instruments/Types/InstrumentFamily";

export interface InstrumentLabels
{
  readonly instrument: (instrument: Instrument) => string;
  readonly family: (family: InstrumentFamily) => string;
  readonly role: (role: string) => string;
}
