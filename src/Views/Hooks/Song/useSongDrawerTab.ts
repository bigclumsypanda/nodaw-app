import { useCallback, useEffect, useState } from "react";

import type { SongDrawerTab } from "@/Application/Preferences/Types/SongDrawerTab";
import { usePreferences } from "@/Views/Providers/Preferences/preferences-context";

export function useSongDrawerTab(): { readonly tab: SongDrawerTab | null; readonly remember: (tab: SongDrawerTab) => void }
{
  const preferences = usePreferences();
  const [tab, setTab] = useState<SongDrawerTab | null>(null);

  useEffect(() => {
    let cancelled = false;

    void preferences.getSongDrawerTab().then((stored) => {
      if (!cancelled) {
        setTab(stored);
      }
    }).catch(() => undefined);

    return () => {
      cancelled = true;
    };
  }, [preferences]);

  const remember = useCallback((next: SongDrawerTab): void => {
    setTab(next);
    void preferences.setSongDrawerTab(next).catch(() => undefined);
  }, [preferences]);

  return { tab, remember };
}
