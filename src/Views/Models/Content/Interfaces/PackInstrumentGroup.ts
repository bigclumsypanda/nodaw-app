import type { InstrumentFamily } from "@/Application/Instruments/Types/InstrumentFamily";

import type { PackInstrumentRow } from "./PackInstrumentRow";

export interface PackInstrumentGroup
{
  readonly family: InstrumentFamily;
  readonly rows: readonly PackInstrumentRow[];
}
