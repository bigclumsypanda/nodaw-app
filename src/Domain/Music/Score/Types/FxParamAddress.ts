import type { FxSlotDef } from "./ScoreAst";

export type FxParamAddress = {
  readonly index: number;
  readonly slot: FxSlotDef;
  readonly param: string;
  readonly range: readonly [number, number];
  readonly band: { readonly index: number; readonly field: "gain" | "hz" } | null;
  readonly pluginParam: number | null;
};
