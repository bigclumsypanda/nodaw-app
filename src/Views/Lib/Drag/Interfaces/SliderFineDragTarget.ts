export interface SliderFineDragTarget
{
  readonly value: number;
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly vertical: boolean;
  readonly change: (value: number) => void;
  readonly commit: (value: number) => void;
}
