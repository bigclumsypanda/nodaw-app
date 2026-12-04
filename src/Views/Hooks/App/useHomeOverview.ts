import type { AgentLibraryServices } from "@/Application/AgentLibrary/Interfaces/AgentLibraryServices";
import type { PluginManager } from "@/Application/Plugins/Models/PluginManager";
import type { PiProviderRegistry } from "@/Application/Providers/Pi/Interfaces/PiProviderRegistry";
import { useMcpServerSnapshot } from "@/Views/Hooks/Chat/useMcpServerSnapshot";
import { usePluginManagerSnapshot } from "@/Views/Hooks/Plugins/usePluginManagerSnapshot";
import { usePiProviders } from "@/Views/Hooks/Providers/usePiProviders";
import type { McpServerController } from "@/Views/Models/Chat/McpServer/McpServerController";
import type { HomeOverview } from "@/Views/Models/Home/Interfaces/HomeOverview";
import { DefaultChatModel } from "@/Views/Models/Home/Models/DefaultChatModel";
import { useContent } from "@/Views/Providers/Content/content-context";

export function useHomeOverview(input: {
  readonly providers: PiProviderRegistry;
  readonly mcpServer: McpServerController;
  readonly plugins: PluginManager;
  readonly library: AgentLibraryServices["counts"];
}): HomeOverview
{
  const providers = usePiProviders(input.providers);
  const server = useMcpServerSnapshot(input.mcpServer);
  const plugins = usePluginManagerSnapshot(input.plugins);
  const content = useContent();

  return {
    model: DefaultChatModel.of(providers.providers),
    modelReady: !providers.loading,
    skills: input.library?.skills ?? null,
    mcpServers: input.library?.mcpServers ?? null,
    serverPort: server.status.state === "running" ? server.status.port : null,
    packs: content.loading ? null : content.packs.length,
    plugins: plugins.ready ? plugins.rows.filter((row) => row.status === "ok").length : null,
  };
}
