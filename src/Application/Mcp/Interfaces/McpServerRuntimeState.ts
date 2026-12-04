import type { McpConnectionStatus } from "../Types/McpConnectionStatus";

export interface McpServerRuntimeState
{
  readonly serverId: string;
  readonly displayName: string;
  readonly status: McpConnectionStatus;
  readonly serverName: string | null;
  readonly serverVersion: string | null;
  readonly protocolVersion: string | null;
  readonly registeredToolCount: number;
  readonly message: string | null;
}
