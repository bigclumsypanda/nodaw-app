import type { TipDefinition } from "./TipDefinition";

export interface TipChoice
{
  readonly tip: TipDefinition;
  readonly key: string | null;
}
