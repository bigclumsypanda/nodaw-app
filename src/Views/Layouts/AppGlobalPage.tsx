import { ContentPage } from "@/Views/Pages/Content/ContentPage";
import { StudioSetupPage } from "@/Views/Pages/Content/StudioSetupPage";
import { PluginsPage } from "@/Views/Pages/Plugins/PluginsPage";
import { McpServerPage } from "@/Views/Pages/Settings/McpServerPage";
import { ProvidersPage } from "@/Views/Pages/Settings/ProvidersPage";
import { SettingsPage } from "@/Views/Pages/Settings/SettingsPage";

import type { AppGlobalPageProps } from "./Shell/Interfaces/AppGlobalPageProps";

export function AppGlobalPage({ view, bridge, piRuntime, mcpServer, plugins, playback }: AppGlobalPageProps)
{
  switch (view) {
    case "providers":
      return <ProvidersPage providerRegistry={piRuntime.providerRegistry} authPort={piRuntime.authPort} />;

    case "mcp":
      return <McpServerPage browser={bridge} controller={mcpServer} />;

    case "studio":
      return <StudioSetupPage />;

    case "content":
      return <ContentPage playback={playback} />;

    case "plugins":
      return <PluginsPage browser={bridge} installer={plugins.installer} library={plugins.library} manager={plugins.manager} sfizz={plugins.sfizz} />;

    case "settings":
      return <SettingsPage bridge={bridge} playback={playback} providerRegistry={piRuntime.providerRegistry} />;
  }
}
