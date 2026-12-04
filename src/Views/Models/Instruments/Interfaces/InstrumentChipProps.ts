import type { Instrument } from "@/Application/Instruments/Types/Instrument";

export interface InstrumentChipProps
{
  readonly instrument: Instrument;
  readonly role?: string;
  readonly count?: number;
  readonly className?: string;
  readonly testId?: string;
}
