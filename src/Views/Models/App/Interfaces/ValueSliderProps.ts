import type { SliderTick } from "./SliderTick";

export interface ValueSliderProps
{
  readonly label: string;
  readonly ariaLabel: string;
  readonly value: number;
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly format: (value: number) => string;
  readonly onCommit: (value: number) => void;
  readonly onPreview?: (value: number | null) => void;
  readonly ticks?: readonly SliderTick[];
  readonly testId?: string;
  readonly disabled?: boolean;
}
