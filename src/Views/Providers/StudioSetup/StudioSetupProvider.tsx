import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";

import { ContentRecommendations } from "@/Application/Content/Models/ContentRecommendations";
import { StudioSetupPlanner } from "@/Application/Content/Models/StudioSetupPlanner";
import { StudioSetupRunner } from "@/Application/Content/Models/StudioSetupRunner";
import { useContent } from "@/Views/Providers/Content/content-context";
import { useNotifications } from "@/Views/Providers/Notifications/notifications-context";
import { useWelcomeTour } from "@/Views/Providers/WelcomeTour/welcome-tour-context";

import type { StudioSetupContextValue } from "./Interfaces/StudioSetupContextValue";
import type { StudioSetupProviderProps } from "./Interfaces/StudioSetupProviderProps";
import { StudioSetupTargetsFactory } from "./Models/StudioSetupTargetsFactory";
import { StudioSetupContext } from "./studio-setup-context";

export function StudioSetupProvider({ bridge, installer, onShow, onLeave, projectOpen, onDone, children }: StudioSetupProviderProps)
{
  const { t } = useTranslation("content");
  const content = useContent();
  const { notify } = useNotifications();
  const tourHolding = useWelcomeTour()?.holding ?? false;
  const [freeBytes, setFreeBytes] = useState<number | null>(null);
  const names = useRef(new Map<string, string>());
  const plugins = useSyncExternalStore((listener) => installer.subscribe(listener), () => installer.snapshot());
  const { refresh, preference, setStudioSetup, acceptTerms } = content;
  const indexRef = useRef(content.index);

  indexRef.current = content.index;

  const runner = useMemo(
    () => new StudioSetupRunner(StudioSetupTargetsFactory.create({ bridge, installer, index: () => indexRef.current, refresh, acceptTerms, setStudioSetup, busyMessage: t("studioSetup.busy") })),
    [acceptTerms, bridge, installer, refresh, setStudioSetup, t],
  );

  const run = useSyncExternalStore((listener) => runner.subscribe(listener), () => runner.snapshot());

  const packs = useMemo(
    () =>
      (content.index?.packs ?? []).filter((pack) =>
        !content.packs.some((installed) => installed.id === pack.id) || content.packs.some((installed) => installed.id === pack.id && ContentRecommendations.update(installed, [pack]) !== null)
      ),
    [content.index, content.packs],
  );

  const items = useMemo(() => StudioSetupPlanner.items({ packs, plugins: plugins.entries }), [packs, plugins.entries]);

  for (const item of items) {
    names.current.set(item.key, item.name);
  }

  useEffect(() => {
    let stop: (() => void) | null = null;
    let active = true;

    void runner.connect().then((unsubscribe) => {
      if (active) {
        stop = unsubscribe;
      } else {
        unsubscribe();
      }
    });

    void installer.load().catch(() => undefined);

    return () => {
      active = false;
      stop?.();
    };
  }, [installer, runner]);

  const refreshPage = useCallback(() => {
    runner.clearFinished();
    void bridge.freeSpace().then(setFreeBytes).catch(() => setFreeBytes(null));
  }, [bridge, runner]);

  const resumed = useRef(false);
  const offered = useRef(false);
  const ready = content.preferenceLoaded && content.index !== null && plugins.loaded;

  useEffect(() => {
    if (!ready) {
      return;
    }

    if (!resumed.current && preference.studioSetup.pending.length > 0) {
      resumed.current = true;
      void runner.start(preference.studioSetup.pending, preference.studioSetup.acceptedTerms);
    }

    if (!tourHolding && !offered.current && !preference.studioSetup.answered && items.length > 0) {
      offered.current = true;
      onShow();
    }
  }, [items.length, onShow, preference.studioSetup, ready, runner, tourHolding]);

  const wasRunning = useRef(false);

  useEffect(() => {
    if (wasRunning.current && !run.running && !run.stopped) {
      const done = [...run.items.values()].filter((status) => status.state === "done").length;

      notify(t("studioSetup.ready", { count: done }), { tone: "success", completion: true });
    }

    wasRunning.current = run.running;
  }, [notify, run, t]);

  const value = useMemo<StudioSetupContextValue>(() => ({
    open: onShow,
    items,
    run,
    names: names.current,
    freeBytes,
    answered: preference.studioSetup.answered,
    refresh: refreshPage,
    install: (keys, acceptedTerms) => {
      void setStudioSetup({ answered: true });
      void runner.start(keys, acceptedTerms);
    },
    skip: () => {
      void setStudioSetup({ answered: true });
      onLeave();
    },
    retry: (key) => void runner.retry(key),
    cancel: () => void runner.cancel(),
    abandon: () => runner.abandon(),
    openLicence: (url) => void bridge.openExternalUrl(url).catch(() => undefined),
    projectOpen,
    done: onDone,
  }), [bridge, freeBytes, items, onDone, onLeave, onShow, preference.studioSetup.answered, projectOpen, refreshPage, run, runner, setStudioSetup]);

  return <StudioSetupContext.Provider value={value}>{children}</StudioSetupContext.Provider>;
}
