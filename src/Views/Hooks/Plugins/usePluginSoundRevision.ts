import { useCallback, useSyncExternalStore } from "react";

import type { PluginParameterEditor } from "@/Application/Plugins/Models/PluginParameterEditor";

export function usePluginSoundRevision(editor: PluginParameterEditor, sound: string): string
{
  return useSyncExternalStore(useCallback((listener: () => void) => editor.subscribe(listener), [editor]), () => editor.revision(sound));
}
