import type { McpServices } from "@/Application/Mcp/Interfaces/McpServices";
import type { RemoteMcpSnapshot } from "@/Application/Mcp/Interfaces/RemoteMcpSnapshot";

import { FakeMcpClientFactory } from "./FakeMcpClientFactory";
import { FakeMcpSecretStore } from "./FakeMcpSecretStore";

const emptySnapshot: RemoteMcpSnapshot = { projectId: null, servers: [], issues: [] };

const resolved = (): Promise<void> => Promise.resolve();

export function fakeMcpServices(): McpServices
{
  const clientFactory = new FakeMcpClientFactory([]);
  const secretStore = new FakeMcpSecretStore();

  return {
    clientFactory,
    secretStore,
    runtime: {
      activate: () => Promise.resolve(emptySnapshot),
      refresh: () => Promise.resolve(emptySnapshot),
      snapshot: () => emptySnapshot,
      bindings: () => [],
      subscribe: () => () => undefined,
      deactivate: resolved,
    },
  };
}
