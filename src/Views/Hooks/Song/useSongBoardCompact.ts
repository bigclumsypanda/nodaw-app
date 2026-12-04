import { useCallback, useEffect, useState } from "react";

import { usePreferences } from "@/Views/Providers/Preferences/preferences-context";

export function useSongBoardCompact(): { readonly compact: boolean; readonly toggle: () => void }
{
  const preferences = usePreferences();
  const [compact, setCompact] = useState(false);

  useEffect(() => {
    let cancelled = false;

    void preferences.getSongBoardCompact().then((stored) => {
      if (!cancelled) {
        setCompact(stored);
      }
    }).catch(() => undefined);

    return () => {
      cancelled = true;
    };
  }, [preferences]);

  const toggle = useCallback((): void => {
    setCompact(!compact);
    void preferences.setSongBoardCompact(!compact).catch(() => undefined);
  }, [compact, preferences]);

  return { compact, toggle };
}
