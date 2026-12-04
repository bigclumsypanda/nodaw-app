import type { RefObject } from "react";

export interface RollZoomInput
{
  readonly scroller: RefObject<HTMLDivElement | null>;
  readonly bars: number;
}
