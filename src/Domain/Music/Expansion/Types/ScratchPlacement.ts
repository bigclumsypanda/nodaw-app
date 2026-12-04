import type { ExpansionBudget } from "./ClipExpansion";

export type ScratchPlacement = {
  readonly startTick: number;
  readonly barTicks: number;
  readonly tempo: number;
  readonly tonicPc: number;
  readonly budget: ExpansionBudget;
};
