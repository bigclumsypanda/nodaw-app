import { SlidersHorizontal } from "lucide-react";
import type { LucideIcon } from "lucide-react";

import { SOUND_CONTROL_KINDS } from "../Config/SoundControlKindsConfig";

export class SoundControlKind
{
  static of(name: string, target: string): { readonly id: string | null; readonly icon: LucideIcon }
  {
    const words = (text: string): readonly string[] => text.toLowerCase().split(/[^a-z0-9]+/u).filter((word) => word !== "");
    const named = words(name);
    const targeted = words(target);
    const found = SOUND_CONTROL_KINDS.find((kind) => kind.words.some((word) => named.includes(word))) ?? SOUND_CONTROL_KINDS.find((kind) => kind.words.some((word) => targeted.includes(word)));

    return found === undefined ? { id: null, icon: SlidersHorizontal } : { id: found.id, icon: found.icon };
  }
}
