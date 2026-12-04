import type { DxOperatorParams } from "@/Application/Audio/Types/DxOperatorParams";

export interface SoundFmOperatorRowProps
{
  // Hardware operator number, 1..6.
  readonly number: number;
  readonly operator: DxOperatorParams;
  readonly editable: boolean;
  readonly onChange: (operator: DxOperatorParams) => void;
}
