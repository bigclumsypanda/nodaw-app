import { AgentLibraryPage } from "@/Views/Containers/Projects/AgentLibraryPage";
import { useHomeOverview } from "@/Views/Hooks/App/useHomeOverview";
import { APP_NAVIGATION_HOME } from "@/Views/Models/App/Config/AppNavigationItems";
import { HomePage } from "@/Views/Pages/Home/HomePage";

import { AppGlobalPage } from "./AppGlobalPage";
import { AppNavigationRail } from "./AppNavigationRail";
import type { HomeWorkspaceProps } from "./Shell/Interfaces/HomeWorkspaceProps";
import { AppShellViews } from "./Shell/Models/AppShellViews";

export function HomeWorkspace({ agentLibrary, bridge, piRuntime, mcpServer, plugins, playback, view, onNavigate, ...home }: HomeWorkspaceProps)
{
  const overview = useHomeOverview({ providers: piRuntime.providerRegistry, mcpServer, plugins: plugins.manager, library: agentLibrary.counts });

  return (
    <div className="flex min-h-0 flex-1">
      <AppNavigationRail primary={APP_NAVIGATION_HOME} view={view} onNavigate={onNavigate} />
      <div key={view} className="h-full min-w-0 flex-1 animate-in fade-in duration-150" data-testid={`home-${view}`}>
        {view === "home" && <HomePage {...home} overview={overview} onNavigate={onNavigate} />}
        {view === "library" && <AgentLibraryPage mcp={agentLibrary.library.mcp} skills={agentLibrary.library.skills} />}
        {AppShellViews.isGlobal(view) && <AppGlobalPage bridge={bridge} mcpServer={mcpServer} piRuntime={piRuntime} playback={playback} plugins={plugins} view={view} />}
      </div>
    </div>
  );
}
