import type { InsertPlan } from "../Types/InsertPlan";

export interface MixLaneChain
{
  readonly owner: string;
  readonly inserts: readonly InsertPlan[];
  readonly fxSlots: ReadonlyMap<number, number>;
  readonly filter: number | null;
  readonly lowcut: number | null;
}
