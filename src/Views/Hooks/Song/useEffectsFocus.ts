import { useCallback, useSyncExternalStore } from "react";

import type { SongEffectsFocus } from "@/Views/Models/Song/Models/SongEffectsFocus";
import type { SongEffectsFocusState } from "@/Views/Models/Song/Types/SongEffectsFocusState";

export function useEffectsFocus(focus: SongEffectsFocus): SongEffectsFocusState | null
{
  return useSyncExternalStore(useCallback((listener: () => void) => focus.subscribe(listener), [focus]), () => focus.state());
}
