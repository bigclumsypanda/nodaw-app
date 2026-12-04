import type { TakeIntensityUnits } from "../Types/TakeIntensityUnits";
import type { TakeVocalStretch } from "../Types/TakeVocalStretch";

export interface TakeVocalMap
{
  readonly bars: readonly TakeVocalStretch[];
  readonly sections: readonly TakeVocalStretch[];
  readonly gaps: readonly { readonly bar: number; readonly label: string }[];
  readonly units: TakeIntensityUnits;
}
