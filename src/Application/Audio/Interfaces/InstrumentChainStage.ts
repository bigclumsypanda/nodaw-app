import type { InstrumentChainBinding } from "./InstrumentChainBinding";

export interface InstrumentChainStage
{
  readonly kind: string;
  readonly params: Readonly<Record<string, unknown>>;
  readonly bindings?: readonly InstrumentChainBinding[];
  readonly tempoSynced?: boolean;
}
