import type { SCRATCH_GESTURES } from "../Config/ScratchGestures";

export type ScratchGesture = (typeof SCRATCH_GESTURES)[number];

export type ScratchPoint = {
  readonly at: number;
  readonly value: number;
};

export type ScratchCurves = {
  readonly motion: ReadonlyArray<ScratchPoint>;
  readonly fader: ReadonlyArray<ScratchPoint>;
  readonly startOffset: number;
};
