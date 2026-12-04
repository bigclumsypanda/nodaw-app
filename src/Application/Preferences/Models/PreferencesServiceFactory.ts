import type { PreferenceRepository } from "@/Application/Persistence/Interfaces/PreferenceRepository";

import { DEFAULT_AGENT_NOTIFICATIONS_PREFERENCE } from "../Config/AgentNotificationsPreferenceConfig";
import { DEFAULT_APP_UPDATES_PREFERENCE } from "../Config/AppUpdatesPreferenceConfig";
import { DEFAULT_ASSISTANT_FILES_PREFERENCE } from "../Config/AssistantFilesPreferenceConfig";
import { DEFAULT_ASSISTANT_PANEL_PREFERENCE } from "../Config/AssistantPanelPreferenceConfig";
import { DEFAULT_AUDIO_PREFERENCE } from "../Config/AudioPreferenceConfig";
import { DEFAULT_AUTHORSHIP_PREFERENCE } from "../Config/AuthorshipPreferenceConfig";
import { DEFAULT_CONTENT_PREFERENCE } from "../Config/ContentPreferenceConfig";
import { DEFAULT_GEAR_PREFERENCE } from "../Config/GearPreferenceConfig";
import { DEFAULT_INTERFACE_SCALE } from "../Config/InterfaceScaleConfig";
import { DEFAULT_MCP_SERVER_PREFERENCE } from "../Config/McpServerPreferenceConfig";
import { DEFAULT_ONBOARDING_PREFERENCE } from "../Config/OnboardingPreferenceConfig";
import { DEFAULT_PLUGINS_PREFERENCE } from "../Config/PluginsPreferenceConfig";
import { CURRENT_PREFERENCES_VERSION, PREFERENCES_KEY } from "../Config/SerializationConfig";
import { DEFAULT_TIPS_PREFERENCE } from "../Config/TipsPreferenceConfig";
import type { AgentNotificationsPreference } from "../Interfaces/AgentNotificationsPreference";
import type { AppPreferenceValue } from "../Interfaces/AppPreferenceValue";
import type { AppUpdatesPreference } from "../Interfaces/AppUpdatesPreference";
import type { AssistantFilesPreference } from "../Interfaces/AssistantFilesPreference";
import type { AssistantPanelPreference } from "../Interfaces/AssistantPanelPreference";
import type { AudioPreference } from "../Interfaces/AudioPreference";
import type { AuthorshipPreference } from "../Interfaces/AuthorshipPreference";
import type { ContentPreference } from "../Interfaces/ContentPreference";
import type { GearPreference } from "../Interfaces/GearPreference";
import type { McpServerPreference } from "../Interfaces/McpServerPreference";
import type { OnboardingPreference } from "../Interfaces/OnboardingPreference";
import type { PluginsPreference } from "../Interfaces/PluginsPreference";
import type { PreferencesService } from "../Interfaces/PreferencesService";
import type { TipsPreference } from "../Interfaces/TipsPreference";
import type { PreferenceLoadState } from "../Types/PreferenceLoadState";
import type { ThemeMode } from "../Types/ThemeMode";
import { PreferenceSerializer } from "./PreferenceSerializer";

export class PreferencesServiceFactory
{
  static create(repository: PreferenceRepository): PreferencesService
  {
    // Serializes read-modify-write cycles so overlapping writes cannot drop each other's slots.
    let writeQueue: Promise<void> = Promise.resolve();

    async function load(): Promise<PreferenceLoadState>
    {
      let raw: string | null;

      try {
        raw = await repository.get(PREFERENCES_KEY);
      } catch {
        return { status: "unavailable", value: null };
      }

      if (raw === null) {
        return { status: "missing", value: null };
      }

      const value = PreferenceSerializer.decode(raw);

      return value === null ? { status: "unusable", value: null } : { status: "ok", value };
    }

    async function read(): Promise<AppPreferenceValue | null>
    {
      return (await load()).value;
    }

    type Patch = Partial<Omit<AppPreferenceValue, "version">>;

    async function writeNow(change: Patch | ((current: AppPreferenceValue) => Patch)): Promise<void>
    {
      const current: AppPreferenceValue = (await read()) ?? { version: CURRENT_PREFERENCES_VERSION };
      const patch = typeof change === "function" ? change(current) : change;

      const next: AppPreferenceValue = {
        ...current,
        ...patch,
        version: CURRENT_PREFERENCES_VERSION,
      };

      await repository.set(PREFERENCES_KEY, PreferenceSerializer.encode(next), new Date().toISOString());
    }

    function write(change: Patch | ((current: AppPreferenceValue) => Patch)): Promise<void>
    {
      const task = writeQueue.then(() => writeNow(change));
      // Keep the chain alive after a failed write; the caller still sees the failure.
      writeQueue = task.then(() => undefined, () => undefined);

      return task;
    }

    return {
      async getLocale()
      {
        return (await read())?.locale ?? null;
      },
      async setLocale(locale)
      {
        await write({ locale });
      },
      async getThemeMode(): Promise<ThemeMode>
      {
        return (await read())?.themeMode ?? "system";
      },
      async setThemeMode(themeMode)
      {
        await write({ themeMode });
      },
      async getInterfaceScale(): Promise<number>
      {
        return (await read())?.interfaceScale ?? DEFAULT_INTERFACE_SCALE;
      },
      async setInterfaceScale(interfaceScale)
      {
        await write({ interfaceScale });
      },
      async getMcpServer(): Promise<McpServerPreference>
      {
        return (await read())?.mcpServer ?? DEFAULT_MCP_SERVER_PREFERENCE;
      },
      async setMcpServer(mcpServer)
      {
        await write({ mcpServer });
      },
      async getAgentNotifications(): Promise<AgentNotificationsPreference>
      {
        return (await read())?.notifications ?? DEFAULT_AGENT_NOTIFICATIONS_PREFERENCE;
      },
      async setAgentNotifications(notifications)
      {
        await write({ notifications });
      },
      async getAppUpdates(): Promise<AppUpdatesPreference>
      {
        return (await read())?.updates ?? DEFAULT_APP_UPDATES_PREFERENCE;
      },
      async setAppUpdates(updates)
      {
        await write({ updates });
      },
      async getAudio(): Promise<AudioPreference>
      {
        return (await read())?.audio ?? DEFAULT_AUDIO_PREFERENCE;
      },
      async setAudio(audio)
      {
        await write({ audio });
      },
      async getSongDrawerTab()
      {
        return (await read())?.songDrawerTab ?? null;
      },
      async setSongDrawerTab(songDrawerTab)
      {
        await write({ songDrawerTab });
      },
      async getSongBoardCompact()
      {
        return (await read())?.songBoardCompact ?? false;
      },
      async setSongBoardCompact(songBoardCompact)
      {
        await write({ songBoardCompact });
      },
      async getAssistantPanel(): Promise<AssistantPanelPreference>
      {
        return (await read())?.assistantPanel ?? DEFAULT_ASSISTANT_PANEL_PREFERENCE;
      },
      async updateAssistantPanel(change)
      {
        await write((current) => ({ assistantPanel: { ...DEFAULT_ASSISTANT_PANEL_PREFERENCE, ...current.assistantPanel, ...change } }));
      },
      async getContent(): Promise<ContentPreference>
      {
        return (await read())?.content ?? DEFAULT_CONTENT_PREFERENCE;
      },
      async setContent(content)
      {
        await write({ content });
      },
      async getPlugins(): Promise<PluginsPreference>
      {
        return (await read())?.plugins ?? DEFAULT_PLUGINS_PREFERENCE;
      },
      async setPlugins(plugins)
      {
        await write({ plugins });
      },
      async getGear(): Promise<GearPreference>
      {
        return (await read())?.gear ?? DEFAULT_GEAR_PREFERENCE;
      },
      async setGear(gear)
      {
        await write({ gear });
      },
      async getAssistantFiles(): Promise<AssistantFilesPreference>
      {
        return (await read())?.assistantFiles ?? DEFAULT_ASSISTANT_FILES_PREFERENCE;
      },
      async setAssistantFiles(assistantFiles)
      {
        await write({ assistantFiles });
      },
      async getAuthorship(): Promise<AuthorshipPreference>
      {
        return (await read())?.authorship ?? DEFAULT_AUTHORSHIP_PREFERENCE;
      },
      async setAuthorship(authorship)
      {
        await write({ authorship });
      },
      async getOnboarding(): Promise<OnboardingPreference>
      {
        return (await read())?.onboarding ?? DEFAULT_ONBOARDING_PREFERENCE;
      },
      async setOnboarding(onboarding)
      {
        await write({ onboarding });
      },
      async getTips(): Promise<TipsPreference>
      {
        return (await read())?.tips ?? DEFAULT_TIPS_PREFERENCE;
      },
      async setTips(tips)
      {
        await write({ tips });
      },
      async getStored()
      {
        return read();
      },
      getLoadState()
      {
        return load();
      },
    };
  }
}
