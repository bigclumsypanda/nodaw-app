import type { McpServerConfig } from "./McpServerConfig";
import type { McpToolBinding } from "./McpToolBinding";
import type { RemoteMcpSnapshot } from "./RemoteMcpSnapshot";

export interface RemoteMcpManager
{
  activate(projectId: string, servers: readonly McpServerConfig[]): Promise<RemoteMcpSnapshot>;
  refresh(projectId: string): Promise<RemoteMcpSnapshot>;
  snapshot(): RemoteMcpSnapshot;
  bindings(): readonly McpToolBinding[];
  subscribe(listener: (snapshot: RemoteMcpSnapshot) => void): () => void;
  deactivate(): Promise<void>;
}
