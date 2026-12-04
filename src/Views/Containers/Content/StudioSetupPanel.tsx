import { ArrowRight, CircleCheck } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Button } from "@/Views/Components/Ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/Views/Components/Ui/empty";
import type { StudioSetupPanelProps } from "@/Views/Models/Content/Interfaces/StudioSetupPanelProps";

import { StudioSetupChooser } from "./StudioSetupChooser";
import { StudioSetupRunView } from "./StudioSetupRunView";

export function StudioSetupPanel(props: StudioSetupPanelProps)
{
  const { t } = useTranslation("content");

  const statuses = [...props.run.items.values()];
  const installed = !props.run.running && !props.run.stopped && statuses.length > 0 && statuses.every((status) => status.state === "done");

  if (statuses.length > 0 && !installed) {
    return <StudioSetupRunView names={props.names} run={props.run} onAbandon={props.onAbandon} onCancel={props.onCancel} onRetry={props.onRetry} />;
  }

  if (installed || props.items.length === 0) {
    return (
      <Empty className="rounded-xl border bg-card" data-testid="studio-setup-complete">
        <EmptyHeader>
          <CircleCheck aria-hidden="true" className="size-8 text-success" />
          <EmptyTitle>{t("studioSetup.complete")}</EmptyTitle>
          <EmptyDescription>{installed ? t("studioSetup.installed", { count: statuses.length }) : t("studioSetup.nothing")}</EmptyDescription>
        </EmptyHeader>
        <Button data-testid="studio-setup-done" onClick={props.onDone}>
          {props.projectOpen ? t("studioSetup.toSongs") : t("studioSetup.toProjects")}
          <ArrowRight aria-hidden="true" />
        </Button>
      </Empty>
    );
  }

  return (
    <StudioSetupChooser
      answered={props.answered}
      freeBytes={props.freeBytes}
      items={props.items}
      onInstall={props.onInstall}
      onOpenLicence={props.onOpenLicence}
      onSkip={props.onSkip}
    />
  );
}
