import type { McpClientHandlers, McpClientPort } from "./McpClientPort";
import type { McpServerConfig } from "./McpServerConfig";

export interface McpConnectInput
{
  readonly config: McpServerConfig;
  readonly authToken: string | null;
}

export interface McpClientFactory
{
  connect(input: McpConnectInput, handlers: McpClientHandlers): Promise<McpClientPort>;
}
