import type { InsertPlan } from "../Types/InsertPlan";

export interface FxChainCompilation
{
  readonly inserts: InsertPlan[];
  readonly slots: ReadonlyMap<number, number>;
  readonly compressor: boolean;
  readonly lowCut: boolean;
  readonly shelves: boolean;
}
