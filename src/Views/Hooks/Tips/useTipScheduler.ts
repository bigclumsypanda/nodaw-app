import { useCallback, useEffect, useEffectEvent, useMemo, useState } from "react";

import { TIP_PACING } from "@/Application/Tips/Config/TipsConfig";
import { TipAnchors } from "@/Views/Lib/Tips/TipAnchors";
import { TipHighlight } from "@/Views/Lib/Tips/TipHighlight";
import { UserActivity } from "@/Views/Lib/Tips/UserActivity";
import type { ShownTip } from "@/Views/Models/Tips/Interfaces/ShownTip";
import type { TipSchedulerInput } from "@/Views/Models/Tips/Interfaces/TipSchedulerInput";

export function useTipScheduler({ coach, active, preference, quiet, onShown, onFollowed }: TipSchedulerInput): { readonly shown: ShownTip | null; readonly close: () => void }
{
  const [shown, setShown] = useState<ShownTip | null>(null);
  const activity = useMemo(() => new UserActivity(), []);

  useEffect(() => activity.attach(window), [activity]);

  useEffect(() => {
    const seen = (): void => {
      if (document.visibilityState === "visible") {
        coach.returned(Date.now());
      }
    };

    document.addEventListener("visibilitychange", seen);
    window.addEventListener("focus", seen);

    return () => {
      document.removeEventListener("visibilitychange", seen);
      window.removeEventListener("focus", seen);
    };
  }, [coach]);

  const close = useCallback((): void => {
    setShown(null);
    coach.closed(Date.now());
  }, [coach]);

  const open = useEffectEvent((next: ShownTip): void => {
    coach.opened(next.choice.tip.id);
    onShown(next.choice.tip.id);
    setShown(next);
  });

  const isQuiet = useEffectEvent(() => document.visibilityState === "visible" && quiet() && !activity.busy());

  const followed = useEffectEvent((next: ShownTip): void => {
    onFollowed(next.choice.tip);
    close();
  });

  useEffect(() => {
    if (!active || shown !== null) {
      return;
    }

    let candidate: { readonly id: string; readonly key: string | null; readonly since: number } | null = null;

    const timer = window.setInterval(() => {
      const now = Date.now();
      const choice = isQuiet() ? coach.next(now, preference(), (tip, keys) => TipAnchors.place(tip, keys)) : null;

      if (choice === null) {
        candidate = null;

        return;
      }

      if (candidate?.id !== choice.tip.id || candidate.key !== choice.key) {
        candidate = { id: choice.tip.id, key: choice.key, since: now };

        return;
      }

      const element = TipAnchors.find(choice.tip.anchor, choice.key);

      if (now - candidate.since >= TIP_PACING.settleMs && element !== null) {
        open({ choice, element });
      }
    }, TIP_PACING.tickMs);

    return () => window.clearInterval(timer);
  }, [active, coach, preference, shown]);

  useEffect(() => {
    if (shown === null) {
      return;
    }

    if (!active) {
      close();

      return;
    }

    const stopPulse = shown.choice.tip.kind === "action" ? TipHighlight.pulse(shown.element) : () => undefined;

    const click = (event: MouseEvent): void => {
      if (event.target instanceof Node && shown.element.contains(event.target)) {
        followed(shown);
      }
    };

    const watch = window.setInterval(() => {
      if (!TipAnchors.present(shown.element)) {
        close();
      }
    }, TIP_PACING.tickMs);

    document.addEventListener("click", click, true);

    return () => {
      stopPulse();
      window.clearInterval(watch);
      document.removeEventListener("click", click, true);
    };
  }, [active, close, shown]);

  return { shown, close };
}
