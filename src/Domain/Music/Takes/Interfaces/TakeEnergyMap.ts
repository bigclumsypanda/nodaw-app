import type { TakeEnergy } from "../Types/TakeEnergy";
import type { TakeIntensityUnits } from "../Types/TakeIntensityUnits";
import type { TakeRegister } from "../Types/TakeRegister";
import type { TakeSectionEnergy } from "../Types/TakeSectionEnergy";

export interface TakeEnergyMap
{
  readonly sections: readonly TakeSectionEnergy[];
  readonly bars: readonly TakeEnergy[];
  readonly voice: TakeRegister | null;
  readonly onsets: number;
  readonly units: TakeIntensityUnits;
}
