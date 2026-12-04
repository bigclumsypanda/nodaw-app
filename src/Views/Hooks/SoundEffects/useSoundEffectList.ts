import { useSyncExternalStore } from "react";

import type { SoundEffect } from "@/Application/SoundEffects/Interfaces/SoundEffect";
import type { SoundEffectLibrary } from "@/Application/SoundEffects/Models/SoundEffectLibrary";

export function useSoundEffectList(library: SoundEffectLibrary): readonly SoundEffect[]
{
  return useSyncExternalStore((listener) => library.subscribe(listener), () => library.list());
}
