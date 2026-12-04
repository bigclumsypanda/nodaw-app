export interface ClipParamSliderProps
{
  readonly name: string;
  readonly label: string;
  readonly value: number;
  readonly onCommit: (value: number) => void;
}
