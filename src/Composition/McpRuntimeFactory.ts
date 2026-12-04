import type { McpServices } from "@/Application/Mcp/Interfaces/McpServices";
import { RemoteMcpManager } from "@/Application/Mcp/Models/RemoteMcpManager";
import type { NativeBridge } from "@/Application/Ports/Interfaces/NativeBridge";
import { NativeMcpOAuthInteraction } from "@/Infrastructure/Mcp/Models/NativeMcpOAuthInteraction";
import { ProviderCredentialMcpSecretStore } from "@/Infrastructure/Mcp/Models/ProviderCredentialMcpSecretStore";
import { SdkMcpClientFactory } from "@/Infrastructure/Mcp/Models/SdkMcpClientFactory";

export class McpRuntimeFactory
{
  static create(bridge: NativeBridge): McpServices
  {
    const secretStore = new ProviderCredentialMcpSecretStore(bridge);

    const clientFactory = new SdkMcpClientFactory({
      fetch: bridge.createMcpFetch(),
      oauth: {
        interaction: new NativeMcpOAuthInteraction(bridge),
        secretStore,
      },
    });

    return {
      clientFactory,
      secretStore,
      runtime: new RemoteMcpManager({ clientFactory, secretStore }),
    };
  }
}
