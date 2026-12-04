import { Pencil, Plug, Plus } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import type { McpConnectionTestResult } from "@/Application/Mcp/Interfaces/McpConnectionTestResult";
import type { McpServerIssue } from "@/Application/Mcp/Interfaces/McpServerIssue";
import type { McpServerView } from "@/Application/Mcp/Interfaces/McpServerView";
import type { ProjectMcpService } from "@/Application/Mcp/Interfaces/ProjectMcpService";
import type { RemoteMcpSnapshot } from "@/Application/Mcp/Interfaces/RemoteMcpSnapshot";
import { ConfirmDeleteButton } from "@/Views/Components/App/ConfirmDeleteButton";
import { InspectorIconButton } from "@/Views/Components/App/InspectorIconButton";
import { PageSection } from "@/Views/Components/App/PageSection";
import { RefreshIcon } from "@/Views/Components/App/RefreshIcon";
import { Button } from "@/Views/Components/Ui/button";
import { Switch } from "@/Views/Components/Ui/switch";
import { cn } from "@/Views/Lib/Cn/cn";
import { REFRESH_BUSY_BUTTON_CLASS } from "@/Views/Models/App/Config/RefreshBusyButton";

import { McpLiveStatus } from "../../Components/Projects/McpLiveStatus";
import { McpServerEditor } from "../../Components/Projects/McpServerEditor";
import { McpTestResult } from "../../Components/Projects/McpTestResult";
import { SettingsListRow } from "../../Components/Projects/SettingsListRow";
import { ENABLED_SWITCH_TONE } from "../../Models/App/Config/InspectorSwitchTone";
import { McpIssueTranslation } from "../../Models/Projects/McpIssueTranslation";
import { EMPTY_MCP_DRAFT, type McpDraftState, toMcpDraft } from "../../Models/Projects/McpServerDraft";
import { McpToolList } from "../../Models/Projects/McpToolList";
import type { AgentLibraryScope } from "../../Models/Projects/Types/AgentLibraryScope";

export interface ProjectMcpSectionProps
{
  readonly projectId: string;
  readonly scope: AgentLibraryScope;
  readonly service: ProjectMcpService;
  readonly runtime?: RemoteMcpSnapshot;
  readonly onNotice: (message: string | null) => void;
  readonly onError: (message: string | null) => void;
}

const EMPTY_RUNTIME: RemoteMcpSnapshot = { projectId: null, servers: [], issues: [] };

export function ProjectMcpSection({ projectId, scope, service, runtime = EMPTY_RUNTIME, onNotice, onError }: ProjectMcpSectionProps)
{
  const { t } = useTranslation();
  const [views, setViews] = useState<readonly McpServerView[]>([]);
  const [draft, setDraft] = useState<McpDraftState | null>(null);
  const [issues, setIssues] = useState<readonly McpServerIssue[]>([]);
  const [secretValue, setSecretValue] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState<string | null>(null);
  const [tests, setTests] = useState<Readonly<Record<string, McpConnectionTestResult>>>({});

  useEffect(() => {
    let disposed = false;

    void (async () => {
      setLoading(true);

      try {
        const next = await service.list(projectId);

        if (!disposed) {
          setViews(next);
          setLoading(false);
        }
      } catch {
        if (!disposed) {
          onError(t("project:mcp.loadFailed"));
          setLoading(false);
        }
      }
    })();

    return () => {
      disposed = true;
    };
  }, [projectId, service, t, onError]);

  const reload = useCallback(async (): Promise<void> => {
    setViews(await service.list(projectId));
  }, [projectId, service]);

  const closeEditor = (): void => {
    setDraft(null);
    setIssues([]);
    setSecretValue("");
  };

  const save = async (): Promise<void> => {
    if (draft === null) {
      return;
    }

    setSaving(true);

    try {
      const result = await service.save(projectId, {
        id: draft.id,
        stableKey: draft.stableKey.trim(),
        displayName: draft.displayName.trim(),
        url: draft.url.trim(),
        enabled: draft.enabled,
        transportPolicy: draft.transportPolicy,
        authMode: draft.authMode,
        secretRef: draft.secretRef.trim() === "" ? null : draft.secretRef.trim(),
        timeoutMs: Number(draft.timeoutMs),
        allowedTools: McpToolList.parse(draft.allowedTools),
        deniedTools: McpToolList.parse(draft.deniedTools) ?? [],
      });

      if (!result.saved) {
        setIssues(result.issues);

        return;
      }

      closeEditor();
      onError(null);
      onNotice(t("project:mcp.saved"));
      await reload();
    } catch {
      onError(t("project:mcp.saveFailed"));
    } finally {
      setSaving(false);
    }
  };

  const remove = async (stableKey: string): Promise<void> => {
    setSaving(true);

    try {
      await service.remove(projectId, stableKey);
      await reload();
    } catch {
      onError(t("project:mcp.saveFailed"));
    } finally {
      setSaving(false);
    }
  };

  const setEnabled = async (view: McpServerView, enabled: boolean): Promise<void> => {
    try {
      await service.setEnabled(projectId, view.stableKey, enabled);
      await reload();
    } catch {
      onError(t("project:mcp.saveFailed"));
    }
  };

  const test = async (view: McpServerView): Promise<void> => {
    setTesting(view.stableKey);

    try {
      const result = await service.testConnection(projectId, view.stableKey);

      setTests((current) => ({ ...current, [view.stableKey]: result }));
    } finally {
      setTesting(null);
    }
  };

  const saveSecret = async (): Promise<void> => {
    if (draft === null || draft.secretRef.trim() === "" || secretValue.length === 0) {
      return;
    }

    setSaving(true);

    try {
      await service.saveSecret(draft.secretRef.trim(), secretValue);
      setSecretValue("");
      onError(null);
      onNotice(t("project:mcp.secretSaved"));
    } catch {
      onError(t("project:mcp.saveFailed"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <PageSection
      icon={Plug}
      description={`${t(`project:mcp.description.${scope}`)} ${t("project:mcp.remoteOnly")}`}
      testId="project-mcp-section"
      title={t(`project:mcp.title.${scope}`)}
      actions={
        <Button disabled={draft !== null} size="sm" variant="outline" onClick={() => setDraft(EMPTY_MCP_DRAFT)}>
          <Plus aria-hidden="true" className="size-3.5" />
          {t("project:mcp.add")}
        </Button>
      }
    >
      {draft !== null && (
        <McpServerEditor
          draft={draft}
          issues={issues}
          secretValue={secretValue}
          saving={saving}
          onChange={setDraft}
          onSecretChange={setSecretValue}
          onSaveSecret={() => void saveSecret()}
          onCancel={closeEditor}
          onSave={() => void save()}
        />
      )}

      <ul className="flex flex-col" data-testid="mcp-server-list">
        {views.map((view) => {
          const result = tests[view.stableKey];
          const live = runtime.servers.find((server) => server.serverId === view.id);

          return (
            <SettingsListRow
              key={view.id}
              muted={!view.enabled}
              subtitle={<span className="block truncate">{view.url}</span>}
              meta={<McpServerMeta view={view} />}
              title={
                <>
                  <span className="truncate">{view.displayName}</span>
                  <span className="shrink-0 font-mono text-xs font-normal text-muted-foreground">{view.stableKey}</span>
                </>
              }
              actions={
                <>
                  <InspectorIconButton
                    className={cn(testing === view.stableKey && REFRESH_BUSY_BUTTON_CLASS)}
                    disabled={testing !== null}
                    label={testing === view.stableKey ? t("project:mcp.testing") : t("project:mcp.test")}
                    onClick={() => void test(view)}
                  >
                    <RefreshIcon spinning={testing === view.stableKey} />
                  </InspectorIconButton>
                  <InspectorIconButton
                    label={t("project:mcp.edit")}
                    onClick={() => {
                      setDraft(toMcpDraft(view));
                      setIssues([]);
                    }}
                  >
                    <Pencil aria-hidden="true" />
                  </InspectorIconButton>
                  <ConfirmDeleteButton
                    confirmLabel={t("project:mcp.confirmDelete")}
                    disabled={saving}
                    label={t("project:mcp.delete")}
                    onConfirm={() => void remove(view.stableKey)}
                  />
                  <Switch
                    aria-label={t(`project:mcp.toggle.${scope}`, { name: view.displayName })}
                    checked={view.enabled}
                    className={cn("ml-1", ENABLED_SWITCH_TONE)}
                    size="sm"
                    onCheckedChange={(enabled) => void setEnabled(view, enabled)}
                  />
                </>
              }
            >
              {live !== undefined && <McpLiveStatus state={live} />}
              {result !== undefined && <McpTestResult result={result} />}
            </SettingsListRow>
          );
        })}
      </ul>
      {!loading && views.length === 0 && draft === null && <p className="text-xs text-muted-foreground">{t("project:mcp.empty")}</p>}

      {runtime.issues.length > 0 && (
        <div className="flex flex-col gap-1 rounded-md border border-destructive/50 bg-destructive/5 p-2" role="alert">
          <p className="text-xs font-medium text-destructive">{t("project:mcp.rejectedTools")}</p>
          <ul className="flex flex-col gap-0.5">
            {runtime.issues.map((issue) => (
              <li key={`${issue.serverId}-${issue.toolName}-${issue.code}`} className="text-sm text-destructive">
                {issue.serverDisplayName} / {issue.toolName}: {t(McpIssueTranslation.toolKey(issue.code))}
              </li>
            ))}
          </ul>
        </div>
      )}
    </PageSection>
  );
}

function McpServerMeta({ view }: { readonly view: McpServerView })
{
  const { t } = useTranslation();

  const authLabel = (): string => {
    switch (view.authMode) {
      case "bearer":
        return t("project:mcp.authBearer", { reference: view.secretRef ?? "" });

      case "oauth":
        return t("project:mcp.authOAuth", { reference: view.secretRef ?? "" });

      default:
        return t("project:mcp.authNone");
    }
  };

  return (
    <>
      {t(`project:mcp.policy.${view.transportPolicy}`)}
      {" · "}
      {authLabel()}
      {view.authMode === "bearer" && !view.secretConfigured && <span className="text-destructive">{` · ${t("project:mcp.secretMissing")}`}</span>}
    </>
  );
}
