import { useCallback, useEffect, useRef, useState } from "react";

import { DEFAULT_TIPS_PREFERENCE } from "@/Application/Preferences/Config/TipsPreferenceConfig";
import type { PreferencesService } from "@/Application/Preferences/Interfaces/PreferencesService";
import type { TipsPreference } from "@/Application/Preferences/Interfaces/TipsPreference";

export function useTipsPreference(preferences: PreferencesService | null): {
  readonly value: TipsPreference;
  readonly loaded: boolean;
  readonly current: () => TipsPreference;
  readonly update: (edit: (preference: TipsPreference) => TipsPreference) => void;
}
{
  const [value, setValue] = useState(DEFAULT_TIPS_PREFERENCE);
  const [loaded, setLoaded] = useState(false);
  const latest = useRef(value);

  useEffect(() => {
    let live = true;

    if (preferences === null) {
      return;
    }

    void preferences.getTips().then((stored) => {
      if (live) {
        latest.current = stored;
        setValue(stored);
        setLoaded(true);
      }
    });

    return () => {
      live = false;
    };
  }, [preferences]);

  const update = useCallback((edit: (preference: TipsPreference) => TipsPreference): void => {
    const next = edit(latest.current);

    if (next === latest.current) {
      return;
    }

    latest.current = next;
    setValue(next);
    preferences?.setTips(next).catch((error: unknown) => console.warn("The tips preference could not be saved", error));
  }, [preferences]);

  const current = useCallback(() => latest.current, []);

  return { value, loaded, current, update };
}
