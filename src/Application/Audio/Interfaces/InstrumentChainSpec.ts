import type { InstrumentChainMacro } from "./InstrumentChainMacro";
import type { InstrumentChainStage } from "./InstrumentChainStage";

export interface InstrumentChainSpec
{
  readonly description: string;
  readonly stages: readonly InstrumentChainStage[];
  readonly macros: Readonly<Partial<Record<InstrumentChainMacro, number>>>;
  readonly makeupDb: number;
}
