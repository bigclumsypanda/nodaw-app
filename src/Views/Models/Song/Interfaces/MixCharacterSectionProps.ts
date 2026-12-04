import type { MixCharacterParam } from "../Types/MixCharacterParam";
import type { MixCharacterView } from "../Types/MixCharacterView";
import type { MixStripView } from "../Types/MixStripView";

export interface MixCharacterSectionProps
{
  readonly character: readonly MixCharacterView[];
  readonly stutter: MixStripView["stutter"];
  readonly onChange: (param: MixCharacterParam, value: number) => void;
  readonly onStutter: (param: "stutter.rate" | "stutter.mode", value: string) => void;
}
