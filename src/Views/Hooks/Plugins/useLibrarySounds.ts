import { useCallback, useSyncExternalStore } from "react";

import type { PluginLibrarySound } from "@/Application/Plugins/Interfaces/PluginLibrarySound";
import type { PluginSoundLibrary } from "@/Application/Plugins/Models/PluginSoundLibrary";

export function useLibrarySounds(library: PluginSoundLibrary): readonly PluginLibrarySound[]
{
  return useSyncExternalStore(useCallback((listener: () => void) => library.subscribe(listener), [library]), () => library.all());
}
