import type { ClipDrumCell } from "./ClipDrumCell";

export interface ClipDrumBar
{
  readonly index: number;
  readonly cells: ReadonlyMap<string, ClipDrumCell>;
}
