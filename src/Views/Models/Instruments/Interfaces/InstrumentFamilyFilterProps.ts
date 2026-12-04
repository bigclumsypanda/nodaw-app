import type { InstrumentFamily } from "@/Application/Instruments/Types/InstrumentFamily";

export interface InstrumentFamilyFilterProps
{
  readonly families: readonly { readonly family: InstrumentFamily; readonly count: number }[];
  readonly total: number;
  readonly value: InstrumentFamily | "all";
  readonly onChange: (value: InstrumentFamily | "all") => void;
  readonly label: string;
  readonly testId: string;
}
