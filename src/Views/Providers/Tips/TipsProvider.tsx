import { useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";

import { TipCoach } from "@/Application/Tips/Models/TipCoach";
import { TipsPreferenceEdits } from "@/Application/Tips/Models/TipsPreferenceEdits";
import type { TipSignal } from "@/Application/Tips/Types/TipSignal";
import { TipPopover } from "@/Views/Containers/Tips/TipPopover";
import { useAgentTipSignals } from "@/Views/Hooks/Tips/useAgentTipSignals";
import { useTipScheduler } from "@/Views/Hooks/Tips/useTipScheduler";
import { useTipsPreference } from "@/Views/Hooks/Tips/useTipsPreference";
import { TipHighlight } from "@/Views/Lib/Tips/TipHighlight";
import { PreferencesContext } from "@/Views/Providers/Preferences/preferences-context";
import { useWelcomeTour } from "@/Views/Providers/WelcomeTour/welcome-tour-context";

import type { TipsProviderProps } from "./Interfaces/TipsProviderProps";
import { TipsContext } from "./tips-context";

export function TipsProvider({ files, soundEffects, active, focused, onOpenSettings, children }: TipsProviderProps)
{
  const preferences = useContext(PreferencesContext);
  const holding = useWelcomeTour()?.holding ?? false;
  const tips = useTipsPreference(preferences);
  const { update } = tips;
  const [coach] = useState(() => new TipCoach(Date.now()));
  const highlight = useRef<(() => void) | null>(null);

  const mark = useCallback((name: string | undefined): void => {
    highlight.current?.();
    highlight.current = name === undefined ? null : TipHighlight.mark(name);
  }, []);

  useEffect(() => () => highlight.current?.(), []);

  useAgentTipSignals(files, soundEffects, (signal) => {
    coach.signal(signal, Date.now());

    if (signal.kind === "turnFinished" && signal.edited) {
      update((preference) => TipsPreferenceEdits.turn(preference));
    }
  });

  useEffect(() => {
    if (focused) {
      coach.signal({ kind: "focus" }, Date.now());
    }
  }, [coach, focused]);

  const quiet = useCallback(() => !holding && !files.editLock.state().agent, [files, holding]);

  const scheduler = useTipScheduler({
    coach,
    active: active && tips.loaded && tips.value.enabled,
    preference: tips.current,
    quiet,
    onShown: (tip) => update((preference) => TipsPreferenceEdits.shown(preference, tip)),
    onFollowed: (tip) => {
      update((preference) => TipsPreferenceEdits.followed(preference, tip.id));
      mark(tip.destination);
    },
  });

  const value = useMemo(() => ({
    enabled: tips.value.enabled,
    used: TipsPreferenceEdits.used(tips.value),
    setEnabled: (enabled: boolean) => update((preference) => TipsPreferenceEdits.enabled(preference, enabled)),
    reset: () => update((preference) => TipsPreferenceEdits.reset(preference)),
    signal: (signal: TipSignal) => coach.signal(signal, Date.now()),
    openSetting: (target: string) => {
      onOpenSettings();
      mark(target);
    },
  }), [coach, mark, onOpenSettings, tips.value, update]);

  const shown = scheduler.shown;

  return (
    <TipsContext.Provider value={value}>
      {children}
      {shown !== null && (
        <TipPopover
          key={`${shown.choice.tip.id}:${shown.choice.key ?? ""}`}
          anchor={shown.element}
          choice={shown.choice}
          onHide={() => {
            update((preference) => TipsPreferenceEdits.hidden(preference, shown.choice.tip.id));
            scheduler.close();
          }}
          onOk={scheduler.close}
          onSettings={() => {
            scheduler.close();
            onOpenSettings();
            mark("tips-setting");
          }}
        />
      )}
    </TipsContext.Provider>
  );
}
