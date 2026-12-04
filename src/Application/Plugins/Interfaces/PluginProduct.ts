import type { InstrumentKind } from "../Types/InstrumentKind";

export interface PluginProduct
{
  readonly name: string;
  readonly kind: "instrument" | "effect";
  readonly ids?: readonly string[];
  readonly vendor: string;
  readonly names: readonly string[];
  readonly instrumentKinds: readonly InstrumentKind[];
  readonly container: boolean;
  readonly presetsAreFinished: boolean;
  readonly notes?: string;
}
