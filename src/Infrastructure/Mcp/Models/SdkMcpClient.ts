import type { Client, Tool } from "@modelcontextprotocol/client";

import type { McpCallResult } from "@/Application/Mcp/Interfaces/McpCallResult";
import type { McpClientHandshake, McpClientPort, McpToolCallInput } from "@/Application/Mcp/Interfaces/McpClientPort";
import type { McpToolDescriptor } from "@/Application/Mcp/Interfaces/McpToolDescriptor";
import { McpToolResultMapper } from "./McpToolResultMapper";

export class SdkMcpClient implements McpClientPort
{
  readonly handshake: McpClientHandshake;
  private readonly client: Client;
  private readonly timeoutMs: number;

  constructor(client: Client, handshake: McpClientHandshake, timeoutMs: number)
  {
    this.client = client;
    this.handshake = handshake;
    this.timeoutMs = timeoutMs;
  }

  async listTools(): Promise<readonly McpToolDescriptor[]>
  {
    const result = await this.client.listTools({}, { timeout: this.timeoutMs });

    return result.tools.map((tool: Tool) => McpToolResultMapper.toDescriptor(tool));
  }

  async callTool(input: McpToolCallInput): Promise<McpCallResult>
  {
    const result = await this.client.callTool({ name: input.name, arguments: { ...input.args } }, { signal: input.signal, timeout: this.timeoutMs });

    return McpToolResultMapper.toCallResult(result);
  }

  async close(): Promise<void>
  {
    await this.client.close();
  }
}
