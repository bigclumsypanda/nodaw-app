import { MessagesSquare } from "lucide-react";
import { useTranslation } from "react-i18next";

import { PageSection } from "@/Views/Components/App/PageSection";
import { Switch } from "@/Views/Components/Ui/switch";
import { ENABLED_SWITCH_TONE } from "@/Views/Models/App/Config/InspectorSwitchTone";
import { AGENT_INTERACTION_ROWS } from "@/Views/Models/Projects/Config/AgentInteractionRows";
import type { ProjectInteractionsSectionProps } from "@/Views/Models/Projects/Interfaces/ProjectInteractionsSectionProps";
import { useEditLock } from "@/Views/Providers/EditLock/edit-lock-context";

export function ProjectInteractionsSection({ projectId, interactions, service, onError }: ProjectInteractionsSectionProps)
{
  const { t } = useTranslation();
  const editLock = useEditLock();

  const toggle = (key: (typeof AGENT_INTERACTION_ROWS)[number]["key"], enabled: boolean): void => {
    service.setInteractions(projectId, { [key]: enabled }).catch(() => onError(t("project:interactions.saveFailed")));
  };

  return (
    <PageSection description={t("project:interactions.description")} icon={MessagesSquare} testId="project-interactions-section" title={t("project:interactions.title")}>
      <ul className="flex flex-col divide-y rounded-lg border">
        {AGENT_INTERACTION_ROWS.map(({ key, icon: Icon }) => (
          <li key={key} className="flex items-center gap-3 px-3 py-2.5">
            <Icon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="text-sm font-medium">{t(`project:interactions.${key}.title`)}</span>
              <span className="text-xs text-muted-foreground">{t(`project:interactions.${key}.description`)}</span>
            </div>
            <Switch
              aria-label={t(`project:interactions.${key}.toggle`)}
              checked={interactions[key]}
              className={ENABLED_SWITCH_TONE}
              data-testid={`project-interactions-${key}`}
              disabled={editLock.locked}
              size="sm"
              onCheckedChange={(enabled) => toggle(key, enabled)}
            />
          </li>
        ))}
      </ul>
    </PageSection>
  );
}
