import { Settings } from "lucide-react";
import { useTranslation } from "react-i18next";

import type { PlaybackSession } from "@/Application/Audio/Models/PlaybackSession";
import type { NativeBridge } from "@/Application/Ports/Interfaces/NativeBridge";
import type { PiProviderRegistry } from "@/Application/Providers/Pi/Interfaces/PiProviderRegistry";
import { WorkspacePage } from "@/Views/Components/App/WorkspacePage";
import { AssistantFilesSection } from "@/Views/Containers/Settings/AssistantFilesSection";
import { AudioSettingsSection } from "@/Views/Containers/Settings/AudioSettingsSection";
import { AuthorshipSettingsSection } from "@/Views/Containers/Settings/AuthorshipSettingsSection";
import { DiagnosticsSettingsSection } from "@/Views/Containers/Settings/DiagnosticsSettingsSection";
import { InterfaceSettingsSection } from "@/Views/Containers/Settings/InterfaceSettingsSection";
import { NotificationsSection } from "@/Views/Containers/Settings/NotificationsSection";
import { SoundGenerationSettingsSection } from "@/Views/Containers/Settings/SoundGenerationSettingsSection";
import { usePreferences } from "@/Views/Providers/Preferences/preferences-context";

export interface SettingsPageProps
{
  readonly bridge?: NativeBridge;
  readonly playback?: PlaybackSession;
  readonly providerRegistry?: PiProviderRegistry;
}

export function SettingsPage({ bridge, playback, providerRegistry }: SettingsPageProps)
{
  const { t } = useTranslation("home");
  const preferences = usePreferences();

  return (
    <WorkspacePage description={t("shell.pages.settings.description")} icon={Settings} layout="sections" title={t("shell.pages.settings.title")} testId="settings-panel">
      <InterfaceSettingsSection />
      {bridge !== undefined && <AudioSettingsSection bridge={bridge} preferences={preferences} {...(playback === undefined ? {} : { session: playback })} />}
      <SoundGenerationSettingsSection />
      <AuthorshipSettingsSection preferences={preferences} />
      <NotificationsSection bridge={bridge} preferences={preferences} />
      <AssistantFilesSection preferences={preferences} />
      {bridge !== undefined && <DiagnosticsSettingsSection bridge={bridge} providerRegistry={providerRegistry} />}
    </WorkspacePage>
  );
}
