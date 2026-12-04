import type { Language } from "@/Shared/Language/Types/Language";

import type { PreferenceLoadState } from "../Types/PreferenceLoadState";
import type { SongDrawerTab } from "../Types/SongDrawerTab";
import type { ThemeMode } from "../Types/ThemeMode";
import type { AgentNotificationsPreference } from "./AgentNotificationsPreference";
import type { AppPreferenceValue } from "./AppPreferenceValue";
import type { AppUpdatesPreference } from "./AppUpdatesPreference";
import type { AssistantFilesPreference } from "./AssistantFilesPreference";
import type { AssistantPanelPreference } from "./AssistantPanelPreference";
import type { AudioPreference } from "./AudioPreference";
import type { AuthorshipPreference } from "./AuthorshipPreference";
import type { ContentPreference } from "./ContentPreference";
import type { GearPreference } from "./GearPreference";
import type { McpServerPreference } from "./McpServerPreference";
import type { OnboardingPreference } from "./OnboardingPreference";
import type { PluginsPreference } from "./PluginsPreference";
import type { TipsPreference } from "./TipsPreference";

export interface PreferencesService
{
  getLocale(): Promise<Language | null>;
  setLocale(locale: Language): Promise<void>;
  getThemeMode(): Promise<ThemeMode>;
  setThemeMode(mode: ThemeMode): Promise<void>;
  getInterfaceScale(): Promise<number>;
  setInterfaceScale(scale: number): Promise<void>;
  getMcpServer(): Promise<McpServerPreference>;
  setMcpServer(settings: McpServerPreference): Promise<void>;
  getAgentNotifications(): Promise<AgentNotificationsPreference>;
  setAgentNotifications(notifications: AgentNotificationsPreference): Promise<void>;
  getAppUpdates(): Promise<AppUpdatesPreference>;
  setAppUpdates(updates: AppUpdatesPreference): Promise<void>;
  getAudio(): Promise<AudioPreference>;
  setAudio(audio: AudioPreference): Promise<void>;
  getSongDrawerTab(): Promise<SongDrawerTab | null>;
  setSongDrawerTab(tab: SongDrawerTab): Promise<void>;
  getSongBoardCompact(): Promise<boolean>;
  setSongBoardCompact(compact: boolean): Promise<void>;
  getAssistantPanel(): Promise<AssistantPanelPreference>;
  updateAssistantPanel(change: Partial<AssistantPanelPreference>): Promise<void>;
  getContent(): Promise<ContentPreference>;
  setContent(content: ContentPreference): Promise<void>;
  getPlugins(): Promise<PluginsPreference>;
  setPlugins(plugins: PluginsPreference): Promise<void>;
  getGear(): Promise<GearPreference>;
  setGear(gear: GearPreference): Promise<void>;
  getAssistantFiles(): Promise<AssistantFilesPreference>;
  setAssistantFiles(assistantFiles: AssistantFilesPreference): Promise<void>;
  getAuthorship(): Promise<AuthorshipPreference>;
  setAuthorship(authorship: AuthorshipPreference): Promise<void>;
  getOnboarding(): Promise<OnboardingPreference>;
  setOnboarding(onboarding: OnboardingPreference): Promise<void>;
  getTips(): Promise<TipsPreference>;
  setTips(tips: TipsPreference): Promise<void>;
  getStored(): Promise<AppPreferenceValue | null>;
  getLoadState(): Promise<PreferenceLoadState>;
}
