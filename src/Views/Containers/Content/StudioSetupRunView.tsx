import { Download } from "lucide-react";
import { useTranslation } from "react-i18next";

import { PageSection } from "@/Views/Components/App/PageSection";
import { Button } from "@/Views/Components/Ui/button";
import { Progress } from "@/Views/Components/Ui/progress";
import type { StudioSetupRunViewProps } from "@/Views/Models/Content/Interfaces/StudioSetupRunViewProps";

import { StudioSetupRunList } from "./StudioSetupRunList";

export function StudioSetupRunView({ run, names, onRetry, onCancel, onAbandon }: StudioSetupRunViewProps)
{
  const { t } = useTranslation("content");
  const statuses = [...run.items.values()];
  const finished = statuses.filter((status) => status.state === "done" || status.state === "failed").length;
  const percent = statuses.length === 0 ? 0 : Math.round((finished / statuses.length) * 100);

  return (
    <PageSection
      actions={
        <>
          {run.running && <Button variant="outline" onClick={onCancel}>{t("studioSetup.cancel")}</Button>}
          {run.stopped && !run.running && <Button data-testid="studio-setup-start-over" variant="outline" onClick={onAbandon}>{t("studioSetup.startOver")}</Button>}
        </>
      }
      description={run.running ? t("studioSetup.runHint") : t("studioSetup.runEnded")}
      icon={Download}
      testId="studio-setup-run-section"
      title={run.running ? t("studioSetup.running") : t("studioSetup.runTitle")}
    >
      <div className="flex items-center gap-3">
        <Progress aria-label={t("studioSetup.runTitle")} className="h-2" value={percent} />
        <span className="shrink-0 text-sm text-muted-foreground tabular-nums">{t("studioSetup.runProgress", { done: finished, total: statuses.length })}</span>
      </div>
      <StudioSetupRunList names={names} run={run} onRetry={onRetry} />
    </PageSection>
  );
}
