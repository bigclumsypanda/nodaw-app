import { LanguageDetector } from "@/Shared/Language/Models/LanguageDetector";

import { CURRENT_PREFERENCES_VERSION } from "../Config/SerializationConfig";
import type { AppPreferenceValue } from "../Interfaces/AppPreferenceValue";
import { PreferenceValueValidator } from "./PreferenceValueValidator";

export class PreferenceSerializer
{
  static encode(value: AppPreferenceValue): string
  {
    return JSON.stringify(value);
  }

  static decode(raw: string): AppPreferenceValue | null
  {
    let parsed: unknown;

    try {
      parsed = JSON.parse(raw);
    } catch {
      return null;
    }

    return PreferenceSerializer.migrate(parsed);
  }

  // No version: legacy payload, migrated; unknown future version: null, never guessed.
  static migrate(value: unknown): AppPreferenceValue | null
  {
    if (typeof value !== "object" || value === null) {
      return null;
    }

    const record = value as Readonly<Record<string, unknown>>;
    const version = record["version"];

    if (version !== undefined && version !== CURRENT_PREFERENCES_VERSION) {
      return null;
    }

    return PreferenceSerializer.normalize(record);
  }

  private static normalize(record: Readonly<Record<string, unknown>>): AppPreferenceValue | null
  {
    const {
      locale,
      themeMode,
      interfaceScale,
      window: windowPreference,
      mcpServer,
      notifications,
      updates,
      audio,
      songDrawerTab,
      songBoardCompact,
      content,
      plugins,
      gear,
      assistantFiles,
      onboarding,
      tips,
      assistantPanel,
      authorship,
    } = record;

    const value: AppPreferenceValue = {
      version: CURRENT_PREFERENCES_VERSION,
      ...(LanguageDetector.isSupported(locale) ? { locale } : {}),
      ...(PreferenceValueValidator.isThemeMode(themeMode) ? { themeMode } : {}),
      ...(PreferenceValueValidator.isInterfaceScale(interfaceScale) ? { interfaceScale } : {}),
      ...(PreferenceValueValidator.isWindowPreference(windowPreference) ? { window: windowPreference } : {}),
      ...(PreferenceValueValidator.isMcpServerPreference(mcpServer) ? { mcpServer } : {}),
      ...(PreferenceValueValidator.isAgentNotificationsPreference(notifications) ? { notifications } : {}),
      ...(PreferenceValueValidator.isAppUpdatesPreference(updates) ? { updates } : {}),
      ...(PreferenceValueValidator.isAudioPreference(audio) ? { audio } : {}),
      ...(PreferenceValueValidator.isSongDrawerTab(songDrawerTab) ? { songDrawerTab } : {}),
      ...(typeof songBoardCompact === "boolean" ? { songBoardCompact } : {}),
      ...(PreferenceValueValidator.isContentPreference(content) ? { content } : {}),
      ...(PreferenceValueValidator.isPluginsPreference(plugins) ? { plugins } : {}),
      ...(PreferenceValueValidator.isGearPreference(gear) ? { gear } : {}),
      ...(PreferenceValueValidator.isAssistantFilesPreference(assistantFiles) ? { assistantFiles } : {}),
      ...(PreferenceValueValidator.isOnboardingPreference(onboarding) ? { onboarding } : {}),
      ...(PreferenceValueValidator.isTipsPreference(tips) ? { tips } : {}),
      ...(PreferenceValueValidator.isAssistantPanelPreference(assistantPanel) ? { assistantPanel } : {}),
      ...(PreferenceValueValidator.isAuthorshipPreference(authorship) ? { authorship } : {}),
    };

    if (Object.keys(value).length === 1) {
      return null;
    }

    return value;
  }
}
