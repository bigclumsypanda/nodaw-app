import { useEffect, useMemo } from "react";
import { useTranslation } from "react-i18next";

import { AgentInquiries } from "@/Application/Agents/Models/AgentInquiries";
import { McpToolAdapter } from "@/Application/Mcp/Models/McpToolAdapter";
import { DEFAULT_AGENT_NOTIFICATIONS_PREFERENCE } from "@/Application/Preferences/Config/AgentNotificationsPreferenceConfig";
import { SongTagsBuilder } from "@/Application/Songs/Models/SongTagsBuilder";
import { CompletionChimePlayer } from "@/Views/Lib/Audio/CompletionChimePlayer";
import { McpServerController } from "@/Views/Models/Chat/McpServer/McpServerController";
import { McpServerToolSetProvider } from "@/Views/Models/Chat/McpServer/McpServerToolSetProvider";
import { AgentCompletionNotifyingRunner } from "@/Views/Models/Chat/Runtime/AgentCompletionNotifyingRunner";
import { EditLockingAgentRunner } from "@/Views/Models/Chat/Runtime/EditLockingAgentRunner";
import type { AgentCompletion } from "@/Views/Models/Chat/Runtime/Interfaces/AgentCompletionAnnouncer";
import { PiProjectAgentRunner } from "@/Views/Models/Chat/Runtime/PiProjectAgentRunner";
import { usePreferences } from "@/Views/Providers/Preferences/preferences-context";

import type { AgentRuntimes } from "./Interfaces/AgentRuntimes";
import type { AgentRuntimesInput } from "./Interfaces/AgentRuntimesInput";

export function useAgentRuntimes(input: AgentRuntimesInput): AgentRuntimes
{
  const {
    bridge,
    piRuntime,
    homeService,
    mcpServices,
    agentResources,
    content,
    contentOffers,
    stems,
    playback,
    plugins,
    gear,
    soundEffects,
    assistantFiles,
    workspaceFiles,
    fileStore,
    takeClips,
    trackLoad,
  } = input;

  const preferences = usePreferences();
  const songTags = useMemo(() => new SongTagsBuilder(() => preferences.getAuthorship()), [preferences]);
  const { t } = useTranslation("settings");

  const shared = useMemo(() => ({
    getProject: () => homeService.projectFiles.current(),
    projectFiles: homeService.projectFiles,
    analysis: bridge,
    getProjectAgentResources: (projectId: string) => agentResources.runtimeResources(projectId),
    instructions: agentResources,
    projectFileActions: {
      admit: (path: string, purpose: "open" | "save") => bridge.grantAssistantProjectPath(path, purpose),
      open: (path: string) => homeService.openProjectFile(path),
      create: (name?: string) => homeService.createProjectFile(name),
    },
    content,
    contentOffers,
    stems,
    preparedTracks: playback?.renderAhead.store,
    studio: playback?.readiness,
    soundGeneration: bridge,
    soundEffects,
    plugins,
    gear,
    assistantFiles,
    workspaceFiles,
    fileStore,
    takeClips,
    trackLoad,
    songTags,
  }), [agentResources, assistantFiles, bridge, content, contentOffers, fileStore, gear, homeService, playback, plugins, songTags, soundEffects, stems, takeClips, trackLoad, workspaceFiles]);

  const chime = useMemo(() => CompletionChimePlayer.create(), []);
  const inquiries = useMemo(() => new AgentInquiries(), []);

  useEffect(() => chime.unlockOnGesture(), [chime]);

  const chatRunner = useMemo(() => {
    const inner = new PiProjectAgentRunner({
      ...shared,
      inquiries,
      piModelRuntime: piRuntime.modelRuntime,
      getProjectMcpTools: (projectId) => {
        if (mcpServices.runtime.snapshot().projectId !== projectId) {
          return [];
        }

        return McpToolAdapter.toAgentTools(mcpServices.runtime.bindings());
      },
    });

    return new AgentCompletionNotifyingRunner({
      inner: new EditLockingAgentRunner(inner, homeService.projectFiles.editLock),
      announcer: {
        announce: async (completion: AgentCompletion): Promise<void> => {
          const settings = await preferences.getAgentNotifications().catch(() => DEFAULT_AGENT_NOTIFICATIONS_PREFERENCE);

          if (!settings.enabled) {
            return;
          }

          if (settings.sound) {
            chime.play(completion.kind);
          }

          if (!settings.system) {
            return;
          }

          const windowFocused = await bridge.isWindowFocused().catch(() => false);

          if (windowFocused) {
            return;
          }

          const granted = await bridge.ensureSystemNotificationPermission().catch(() => false);

          if (!granted) {
            return;
          }

          await bridge.showSystemNotification({
            title: t(completion.kind === "finished" ? "notifications.doneTitle" : "notifications.errorTitle"),
            body: completion.kind === "finished" ? t("notifications.doneBody") : t("notifications.errorBody", { message: completion.message ?? t("notifications.unknownError") }),
          }).catch(() => undefined);
        },
      },
    });
  }, [bridge, chime, homeService, inquiries, mcpServices, piRuntime.modelRuntime, preferences, shared, t]);

  const mcpServer = useMemo(() =>
    new McpServerController({
      host: bridge,
      preferences,
      toolSets: new McpServerToolSetProvider(shared),
      editLock: homeService.projectFiles.editLock,
      fileActionsEnabled: () => preferences.getAssistantFiles().then((files) => files.enabled),
      projectFiles: homeService.projectFiles,
    }), [bridge, homeService, preferences, shared]);

  useEffect(() => {
    void mcpServer.initialize().catch((error: unknown) => {
      console.warn("[nodaw] MCP server host unavailable", error);
    });

    return () => mcpServer.dispose();
  }, [mcpServer]);

  return { chatRunner, mcpServer, inquiries };
}
