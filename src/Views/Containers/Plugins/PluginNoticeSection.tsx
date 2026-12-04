import { ShieldAlert } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Alert, AlertDescription, AlertTitle } from "@/Views/Components/Ui/alert";
import { Button } from "@/Views/Components/Ui/button";
import type { PluginSectionProps } from "@/Views/Models/Plugins/Interfaces/PluginSectionProps";

export function PluginNoticeSection({ manager, snapshot }: PluginSectionProps)
{
  const { t } = useTranslation("plugins");

  if (snapshot.noticeAccepted) {
    return null;
  }

  return (
    <Alert data-testid="plugins-notice">
      <ShieldAlert aria-hidden="true" />
      <AlertTitle>{t("notice.title")}</AlertTitle>
      <AlertDescription className="flex flex-col items-start gap-2">
        <span>{t("notice.body")}</span>
        <Button data-testid="plugins-notice-accept" size="sm" variant="outline" onClick={() => void manager.acceptNotice()}>
          {t("notice.accept")}
        </Button>
      </AlertDescription>
    </Alert>
  );
}
