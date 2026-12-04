import type { Language } from "@/Shared/Language/Types/Language";

import type { SongDrawerTab } from "../Types/SongDrawerTab";
import type { ThemeMode } from "../Types/ThemeMode";
import type { AgentNotificationsPreference } from "./AgentNotificationsPreference";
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
import type { WindowPreference } from "./WindowPreference";

export interface AppPreferenceValue
{
  readonly version: 1;
  readonly locale?: Language;
  readonly themeMode?: ThemeMode;
  readonly interfaceScale?: number;
  readonly window?: WindowPreference;
  readonly mcpServer?: McpServerPreference;
  readonly notifications?: AgentNotificationsPreference;
  readonly updates?: AppUpdatesPreference;
  readonly audio?: AudioPreference;
  readonly songDrawerTab?: SongDrawerTab;
  readonly songBoardCompact?: boolean;
  readonly content?: ContentPreference;
  readonly plugins?: PluginsPreference;
  readonly gear?: GearPreference;
  readonly assistantFiles?: AssistantFilesPreference;
  readonly onboarding?: OnboardingPreference;
  readonly tips?: TipsPreference;
  readonly assistantPanel?: AssistantPanelPreference;
  readonly authorship?: AuthorshipPreference;
}
