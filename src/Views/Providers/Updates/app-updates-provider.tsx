import { useEffect } from "react";
import { useTranslation } from "react-i18next";

import type { AppUpdateState } from "@/Application/Updates/Types/AppUpdateState";

import { useNotifications } from "../Notifications/notifications-context";
import { AppUpdatesContext } from "./app-updates-context";
import { APP_UPDATES_PROVIDER_CONFIG } from "./Config/AppUpdatesProviderConfig";
import type { AppUpdatesProviderProps } from "./Interfaces/AppUpdatesProviderProps";

export function AppUpdatesProvider({ service, children }: AppUpdatesProviderProps)
{
  const { t } = useTranslation("app");
  const { notify } = useNotifications();

  useEffect(() => service.start(), [service]);

  useEffect(() => {
    let previous: AppUpdateState = service.getSnapshot().state;

    return service.subscribe(() => {
      const { state } = service.getSnapshot();
      const justDownloaded = state.phase === "ready" && previous.phase === "downloading";

      previous = state;

      if (!justDownloaded) {
        return;
      }

      notify(t("updates.readyToast", { version: state.release.version }), {
        tone: "info",
        durationMs: APP_UPDATES_PROVIDER_CONFIG.readyToastMs,
        action: { label: t("updates.actions.install"), onClick: () => void service.install() },
      });
    });
  }, [notify, service, t]);

  return <AppUpdatesContext.Provider value={service}>{children}</AppUpdatesContext.Provider>;
}
