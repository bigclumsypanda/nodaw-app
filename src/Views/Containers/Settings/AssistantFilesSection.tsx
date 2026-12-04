import { FolderCog } from "lucide-react";
import { useEffect, useMemo, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";

import { AssistantSettings } from "@/Application/AssistantFiles/Models/AssistantSettings";
import type { PreferencesService } from "@/Application/Preferences/Interfaces/PreferencesService";
import { PageSection } from "@/Views/Components/App/PageSection";
import { SettingRow } from "@/Views/Components/App/SettingRow";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/Views/Components/Ui/collapsible";
import { Switch } from "@/Views/Components/Ui/switch";
import { useAssistantFiles } from "@/Views/Providers/AssistantFiles/assistant-files-context";

import { ENABLED_SWITCH_TONE } from "../../Models/App/Config/InspectorSwitchTone";

interface AssistantFilesSectionProps
{
  readonly preferences: PreferencesService;
}

export function AssistantFilesSection({ preferences }: AssistantFilesSectionProps)
{
  const { t } = useTranslation("settings");
  const context = useAssistantFiles();

  const settings = useMemo(() => (context === null ? null : new AssistantSettings({ port: context.services.studio, preferences, activity: context.services.activity, projectId: context.projectId })), [
    context,
    preferences,
  ]);

  const state = useSyncExternalStore((listener) => settings?.subscribe(listener) ?? (() => undefined), () => settings?.snapshot() ?? null);

  useEffect(() => {
    if (settings === null) {
      return undefined;
    }

    let stop: (() => void) | null = null;
    let cancelled = false;

    void settings.load().then((unsubscribe) => {
      if (cancelled) {
        unsubscribe();
      } else {
        stop = unsubscribe;
      }
    });

    return () => {
      cancelled = true;
      stop?.();
    };
  }, [settings]);

  if (settings === null || state === null) {
    return null;
  }

  return (
    <PageSection
      description={t("assistantFiles.description")}
      icon={FolderCog}
      testId="settings-assistant-files"
      title={t("assistantFiles.title")}
      actions={
        <Switch
          aria-label={t("assistantFiles.enabled")}
          checked={state.enabled}
          className={ENABLED_SWITCH_TONE}
          data-testid="settings-assistant-files-toggle"
          onCheckedChange={(enabled) => void settings.setEnabled(enabled)}
        />
      }
    >
      <p className="text-sm text-muted-foreground">{state.enabled ? t("assistantFiles.enabledHint") : t("assistantFiles.disabledHint")}</p>
      {state.locations !== null && (
        <div className="flex flex-col">
          {([["libraries", state.locations.libraries], ["exports", state.locations.exports]] as const).map(([kind, path]) => (
            <SettingRow key={kind} label={t(`assistantFiles.${kind}`)} muted={!state.enabled} testId={`settings-assistant-location-${kind}`}>
              <span className="max-w-md truncate rounded-md border bg-muted/40 px-2.5 py-1 font-mono text-xs" title={path}>{path}</span>
            </SettingRow>
          ))}
        </div>
      )}
      {state.activity.length > 0 && (
        <Collapsible className="text-sm" data-testid="settings-assistant-activity">
          <CollapsibleTrigger className="text-muted-foreground underline-offset-2 hover:text-foreground hover:underline">
            {t("assistantFiles.activity", { count: state.activity.length })}
          </CollapsibleTrigger>
          <CollapsibleContent>
            <ul className="mt-2 flex max-h-64 flex-col gap-1 overflow-y-auto">
              {state.activity.map((entry) => (
                <li key={`${entry.at}-${entry.summary}`} className="truncate" title={entry.summary}>
                  <span className="mr-2 text-muted-foreground tabular-nums">{new Date(entry.at).toLocaleString()}</span>
                  {entry.summary}
                </li>
              ))}
            </ul>
          </CollapsibleContent>
        </Collapsible>
      )}
      {state.error !== null && <p className="text-sm text-destructive">{state.error}</p>}
    </PageSection>
  );
}
