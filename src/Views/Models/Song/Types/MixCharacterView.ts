import type { MixCharacterParam } from "./MixCharacterParam";

export interface MixCharacterView
{
  readonly param: MixCharacterParam;
  readonly value: number;
  readonly automatedIn: readonly string[];
}
