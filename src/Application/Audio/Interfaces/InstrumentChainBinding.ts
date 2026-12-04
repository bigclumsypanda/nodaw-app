import type { InstrumentChainMacro } from "./InstrumentChainMacro";

export interface InstrumentChainBinding
{
  readonly macro: InstrumentChainMacro;
  readonly param: string;
  readonly range: readonly [number, number];
}
