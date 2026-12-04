import type { TakeRegister } from "./TakeRegister";
import type { TakeTier } from "./TakeTier";

export type TakeEnergy = {
  readonly mixDb: number | null;
  readonly vocalDb: number | null;
  readonly sung: number;
  readonly register: TakeRegister | null;
  readonly height: number | null;
  readonly onsets: number | null;
  readonly score: number;
  readonly tier: TakeTier;
};
