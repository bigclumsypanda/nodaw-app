import { ExternalLink, MonitorCog } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Alert, AlertDescription, AlertTitle } from "@/Views/Components/Ui/alert";
import { Button } from "@/Views/Components/Ui/button";
import type { WindowsPluginsSectionProps } from "@/Views/Models/Plugins/Interfaces/WindowsPluginsSectionProps";

const YABRIDGE_URL = "https://github.com/robbert-vdh/yabridge";

export function WindowsPluginsSection({ snapshot, browser }: WindowsPluginsSectionProps)
{
  const { t } = useTranslation("plugins");
  const bridged = snapshot.rows.filter((row) => row.bridged).length;

  if (bridged === 0) {
    return null;
  }

  return (
    <Alert data-testid="plugins-windows">
      <MonitorCog aria-hidden="true" />
      <AlertTitle>{t("windows.title")}</AlertTitle>
      <AlertDescription className="flex flex-col items-start gap-1.5">
        <span>{t("windows.body")}</span>
        <span>{t("windows.steps")}</span>
        <span>{t("windows.limits")}</span>
        <span>{t("windows.realtime")}</span>
        {bridged > 0 && <span data-testid="plugins-windows-found">{t("windows.found", { count: bridged })}</span>}
        <Button data-testid="plugins-windows-yabridge" size="sm" variant="outline" onClick={() => void browser.openExternalUrl(YABRIDGE_URL).catch(() => undefined)}>
          <ExternalLink aria-hidden="true" className="size-3.5" />
          {t("windows.open")}
        </Button>
      </AlertDescription>
    </Alert>
  );
}
