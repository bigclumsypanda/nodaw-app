import type { Instrument } from "@/Application/Instruments/Types/Instrument";
import type { InstrumentFamily } from "@/Application/Instruments/Types/InstrumentFamily";
import type { ContentPackInstrument } from "@/Application/Ports/Interfaces/ContentPort";

export interface PackInstrumentRow
{
  readonly entry: ContentPackInstrument;
  readonly instrument: Instrument;
  readonly family: InstrumentFamily;
  readonly name: string;
}
