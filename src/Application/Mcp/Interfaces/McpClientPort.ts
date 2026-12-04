import type { McpCallResult } from "./McpCallResult";
import type { McpToolDescriptor } from "./McpToolDescriptor";

export interface McpClientHandshake
{
  readonly serverName: string | null;
  readonly serverVersion: string | null;
  readonly protocolVersion: string | null;
}

export interface McpClientHandlers
{
  readonly onToolsChanged: (tools: readonly McpToolDescriptor[]) => void;
  readonly onError: (error: Error) => void;
  readonly onClosed: () => void;
}

export interface McpToolCallInput
{
  readonly name: string;
  readonly args: Readonly<Record<string, unknown>>;
  readonly signal?: AbortSignal;
}

export interface McpClientPort
{
  readonly handshake: McpClientHandshake;
  listTools(): Promise<readonly McpToolDescriptor[]>;
  callTool(input: McpToolCallInput): Promise<McpCallResult>;
  close(): Promise<void>;
}
