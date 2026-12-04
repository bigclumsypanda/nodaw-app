import { useEffect, useMemo, useRef } from "react";

import type { AssistantFileServices } from "@/Application/AssistantFiles/Interfaces/AssistantFileServices";
import { AssistantActivityLog } from "@/Application/AssistantFiles/Models/AssistantActivityLog";
import { AssistantContentServices } from "@/Application/AssistantFiles/Models/AssistantContentServices";
import type { DatabaseService } from "@/Application/Persistence/Interfaces/DatabaseService";
import type { NativeBridge } from "@/Application/Ports/Interfaces/NativeBridge";
import type { PreferencesService } from "@/Application/Preferences/Interfaces/PreferencesService";
import type { SongsExporter } from "@/Application/Songs/Models/SongsExporter";
import type { AssistantFilesContextValue } from "@/Views/Providers/AssistantFiles/Interfaces/AssistantFilesContextValue";
import type { ContentLibrary } from "@/Views/Providers/Content/Interfaces/ContentLibrary";
import type { ShowNotificationOptions } from "@/Views/Providers/Notifications/Interfaces/NotificationsContextValue";

export function useAssistantFileServices(input: {
  readonly bridge: NativeBridge;
  readonly persistence: DatabaseService;
  readonly preferences: PreferencesService;
  readonly content: ContentLibrary;
  readonly songsExporter: SongsExporter;
  readonly projectId: string | null;
  readonly notify: (message: string, options?: ShowNotificationOptions) => void;
}): AssistantFilesContextValue
{
  const { bridge, persistence, preferences, content, songsExporter, projectId, notify } = input;
  const contentRef = useRef(content);

  useEffect(() => {
    contentRef.current = content;
  }, [content]);

  const activity = useMemo(() => new AssistantActivityLog(persistence.assistantActivity), [persistence]);
  const importer = content.libraries;

  const services = useMemo((): AssistantFileServices => ({
    studio: bridge,
    enabled: async () => (await preferences.getAssistantFiles()).enabled,
    activity,
    content: new AssistantContentServices({ port: bridge, importer, installed: () => contentRef.current.packs, refresh: () => contentRef.current.refresh() }),
    exportSongs: (options, run) => songsExporter.export(options, run?.onStep ?? (() => undefined), run?.signal),
  }), [activity, bridge, importer, preferences, songsExporter]);

  useEffect(() =>
    activity.subscribe((project, entry) => {
      if (project === projectId) {
        notify(entry.summary, { tone: "info" });
      }
    }), [activity, notify, projectId]);

  return useMemo(() => ({ services, projectId }), [projectId, services]);
}
