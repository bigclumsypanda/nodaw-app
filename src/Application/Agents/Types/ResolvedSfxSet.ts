import type { MakeSfxSet } from "../Interfaces/MakeSfxSet";
import type { SfxVariantEntry } from "./SfxVariantEntry";

export interface ResolvedSfxSet
{
  readonly set: MakeSfxSet;
  readonly source: "builtin" | "project" | "library" | "inline";
  readonly entries: readonly SfxVariantEntry[];
}
