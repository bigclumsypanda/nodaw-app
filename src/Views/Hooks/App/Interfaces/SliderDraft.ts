export interface SliderDraft
{
  readonly value: number;
  readonly dragging: boolean;
  readonly sliderProps: {
    readonly value: number[];
    readonly onValueChange: (values: number[]) => void;
    readonly onValueCommit: (values: number[]) => void;
  };
}
