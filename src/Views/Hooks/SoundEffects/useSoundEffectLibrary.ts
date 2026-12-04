import { useEffect, useMemo } from "react";

import type { SoundEffectStorePort } from "@/Application/Ports/Interfaces/SoundEffectStorePort";
import type { SoundEffectRepositoryLike } from "@/Application/SoundEffects/Interfaces/SoundEffectRepositoryLike";
import { SoundEffectLibrary } from "@/Application/SoundEffects/Models/SoundEffectLibrary";

export function useSoundEffectLibrary(repository: SoundEffectRepositoryLike | null, store: SoundEffectStorePort | null): SoundEffectLibrary
{
  const library = useMemo(() => new SoundEffectLibrary(repository, store), [repository, store]);

  useEffect(() => {
    library.load().catch((error: unknown) => console.warn("[nodaw] the sound effect library could not be read", error));
  }, [library]);

  return library;
}
