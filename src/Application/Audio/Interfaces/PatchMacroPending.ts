import type { MacroCurve } from "@/Application/Audio/Types/MacroCurve";

export interface PatchMacroPending
{
  readonly name: string;
  readonly node: string;
  readonly param: string;
  readonly min: number;
  readonly max: number;
  readonly curve: MacroCurve;
  readonly default: number | null;
}
