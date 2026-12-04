import type { MixLaneChain } from "./MixLaneChain";
import type { SoundMacroTable } from "./SoundMacroTable";

export interface AutomationLaneSources
{
  readonly fxSlots?: ReadonlyMap<string, ReadonlyMap<number, number>>;
  readonly soundMacros?: ReadonlyMap<string, SoundMacroTable | null>;
  readonly mixChains?: readonly MixLaneChain[];
}
