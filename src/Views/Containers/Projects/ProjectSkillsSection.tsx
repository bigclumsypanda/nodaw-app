import { BookOpen, Copy, Pencil, Plus } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

import { PersistenceError } from "@/Application/Persistence/Errors/PersistenceError";
import { AgentResourceError } from "@/Application/Projects/AgentResources/AgentResourceError";
import { ProjectSkillValidator } from "@/Application/Projects/AgentResources/ProjectSkillValidator";
import type { AgentSkillsService } from "@/Application/Projects/Interfaces/AgentSkillsService";
import type { ProjectSkillSummary } from "@/Application/Projects/Interfaces/ProjectSkillSummary";
import { ConfirmDeleteButton } from "@/Views/Components/App/ConfirmDeleteButton";
import { InspectorIconButton } from "@/Views/Components/App/InspectorIconButton";
import { PageSection } from "@/Views/Components/App/PageSection";
import { Button } from "@/Views/Components/Ui/button";
import { Switch } from "@/Views/Components/Ui/switch";
import { cn } from "@/Views/Lib/Cn/cn";

import { SettingsListRow } from "../../Components/Projects/SettingsListRow";
import { SkillEditor } from "../../Components/Projects/SkillEditor";
import { StyleCardPicker } from "../../Components/Projects/StyleCardPicker";
import { ENABLED_SWITCH_TONE } from "../../Models/App/Config/InspectorSwitchTone";
import type { SkillDraftState } from "../../Models/Projects/Interfaces/SkillDraftState";
import { SkillDraft } from "../../Models/Projects/SkillDraft";
import type { AgentLibraryScope } from "../../Models/Projects/Types/AgentLibraryScope";

interface ProjectSkillsSectionProps
{
  readonly service: AgentSkillsService;
  readonly projectId: string;
  readonly scope: AgentLibraryScope;
  readonly onNotice: (message: string | null) => void;
  readonly onError: (message: string | null) => void;
}

export function ProjectSkillsSection({ service, projectId, scope, onNotice, onError }: ProjectSkillsSectionProps)
{
  const { t } = useTranslation();
  const [skills, setSkills] = useState<readonly ProjectSkillSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [draft, setDraft] = useState<SkillDraftState | null>(null);
  const [saving, setSaving] = useState(false);
  const [libraryEnabled, setLibraryEnabled] = useState(true);

  const issues = useMemo(() => (draft === null ? [] : ProjectSkillValidator.validateDraft(SkillDraft.toSaveInput(draft))), [draft]);
  const hasErrors = issues.some((issue) => issue.severity === "error");

  const refresh = useCallback(async (): Promise<void> => {
    setLoading(true);

    try {
      const [listed, enabled] = await Promise.all([service.listSkills(projectId), scope === "project" ? service.isSkillsEnabled(projectId) : Promise.resolve(true)]);
      setSkills(listed);
      setLibraryEnabled(enabled);
      onError(null);
    } catch {
      onError(t("project:skills.loadFailed"));
    } finally {
      setLoading(false);
    }
  }, [onError, projectId, scope, service, t]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const mutate = async (action: () => Promise<readonly ProjectSkillSummary[]>, failureKey: string, notice?: string): Promise<boolean> => {
    setSaving(true);

    try {
      setSkills(await action());
      onError(null);

      if (notice !== undefined) {
        onNotice(notice);
      }

      return true;
    } catch {
      onError(t(failureKey));

      return false;
    } finally {
      setSaving(false);
    }
  };

  const toggleLibrary = async (enabled: boolean): Promise<void> => {
    try {
      setLibraryEnabled(await service.setSkillsEnabled(projectId, enabled));
      onError(null);
    } catch {
      onError(t("project:skills.saveFailed"));
    }
  };

  const startCreate = (): void => {
    setDraft(SkillDraft.empty());
    onError(null);
  };

  const startEdit = async (skill: ProjectSkillSummary): Promise<void> => {
    const loaded = await service.loadSkill(projectId, skill.name);

    if (loaded === null) {
      return;
    }

    setDraft({
      previousName: loaded.name,
      name: loaded.name,
      description: loaded.description,
      body: loaded.body,
      enabled: loaded.enabled,
      resources: loaded.resources.map((resource) => ({ ...resource, draftId: crypto.randomUUID() })),
    });

    onError(null);
  };

  const save = async (): Promise<void> => {
    if (draft === null || hasErrors) {
      return;
    }

    setSaving(true);

    try {
      setSkills(await service.saveSkill(projectId, SkillDraft.toSaveInput(draft)));
      setDraft(null);
      onNotice(t("project:skills.saved"));
      onError(null);
    } catch (error) {
      onError(saveFailureMessage(error, draft.name));
    } finally {
      setSaving(false);
    }
  };

  const saveFailureMessage = (error: unknown, name: string): string => {
    if (error instanceof PersistenceError && error.code === "db.constraint") {
      return t("project:skills.saveConflict", { name });
    }

    if (error instanceof AgentResourceError && error.issues.length > 0) {
      return error.issues.map((issue) => t(SkillDraft.issueKey(issue))).join("; ");
    }

    return t("project:skills.saveFailed");
  };

  return (
    <PageSection
      icon={BookOpen}
      description={t(`project:skills.description.${scope}`)}
      testId="project-skills-section"
      tipTarget="project-skills"
      title={t(`project:skills.title.${scope}`)}
      actions={
        <>
          <Button disabled={draft !== null} size="sm" variant="outline" onClick={startCreate}>
            <Plus aria-hidden="true" className="size-3.5" />
            {t("project:skills.new")}
          </Button>
          {scope === "project" && (
            <Switch
              aria-label={t("project:skills.toggleLibrary")}
              checked={libraryEnabled}
              className={ENABLED_SWITCH_TONE}
              data-testid="project-skills-toggle"
              size="sm"
              onCheckedChange={(enabled) => void toggleLibrary(enabled)}
            />
          )}
        </>
      }
    >
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">
          {t(scope === "library" ? "project:skills.libraryHint" : `project:skills.${libraryEnabled ? "enabledHint" : "disabledHint"}`)}
        </p>
        <StyleCardPicker
          disabled={saving}
          existing={skills.map((skill) => skill.name)}
          projectId={projectId}
          service={service}
          onAdded={(name) => void mutate(() => service.listSkills(projectId), "project:skills.loadFailed", t("project:skills.cardAdded", { name }))}
          onError={onError}
        />
      </div>

      {draft !== null && (
        <SkillEditor
          draft={draft}
          issues={issues}
          saving={saving}
          onChange={setDraft}
          onCancel={() => setDraft(null)}
          onSave={() => void save()}
        />
      )}

      <ul className="flex flex-col" data-testid="skill-list">
        {skills.map((skill) => (
          <SettingsListRow
            key={skill.name}
            muted={!skill.enabled}
            subtitle={skill.description.length > 0 ? skill.description : t("project:skills.noDescription")}
            meta={t("project:skills.resourceCount", { count: skill.resourceCount })}
            title={<span className="truncate font-mono">{skill.name}</span>}
            actions={
              <>
                <InspectorIconButton
                  label={t("project:skills.duplicate")}
                  onClick={() => void mutate(() => service.duplicateSkill(projectId, skill.name), "project:skills.saveFailed", t("project:skills.duplicated", { name: skill.name }))}
                >
                  <Copy aria-hidden="true" />
                </InspectorIconButton>
                <InspectorIconButton label={t("project:skills.edit")} onClick={() => void startEdit(skill)}>
                  <Pencil aria-hidden="true" />
                </InspectorIconButton>
                <ConfirmDeleteButton
                  confirmLabel={t("project:skills.confirmDelete")}
                  disabled={saving}
                  label={t("project:skills.delete")}
                  onConfirm={() => void mutate(() => service.deleteSkill(projectId, skill.name), "project:skills.deleteFailed", t("project:skills.deleted", { name: skill.name }))}
                />
                <Switch
                  aria-label={t(`project:skills.toggle.${scope}`, { name: skill.name })}
                  checked={skill.enabled}
                  className={cn("ml-1", ENABLED_SWITCH_TONE)}
                  disabled={saving}
                  size="sm"
                  onCheckedChange={(enabled) => void mutate(() => service.setSkillEnabled(projectId, skill.name, enabled), "project:skills.saveFailed")}
                />
              </>
            }
          />
        ))}
      </ul>
      {!loading && skills.length === 0 && draft === null && <p className="text-xs text-muted-foreground">{t("project:skills.empty")}</p>}
    </PageSection>
  );
}
