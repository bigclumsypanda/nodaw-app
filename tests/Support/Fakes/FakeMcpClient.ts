import type { McpCallResult } from "@/Application/Mcp/Interfaces/McpCallResult";
import type { McpClientPort, McpToolCallInput } from "@/Application/Mcp/Interfaces/McpClientPort";
import type { McpToolDescriptor } from "@/Application/Mcp/Interfaces/McpToolDescriptor";

export class FakeMcpClient implements McpClientPort
{
  readonly handshake = { serverName: "fake", serverVersion: "1.0.0", protocolVersion: "2025-06-18" };
  readonly calls: McpToolCallInput[] = [];
  closed = false;
  private readonly tools: readonly McpToolDescriptor[];

  constructor(tools: readonly McpToolDescriptor[])
  {
    this.tools = tools;
  }

  listTools(): Promise<readonly McpToolDescriptor[]>
  {
    return Promise.resolve(this.tools);
  }

  callTool(input: McpToolCallInput): Promise<McpCallResult>
  {
    this.calls.push(input);

    return Promise.resolve({ isError: false, content: [{ type: "text", text: "ok" }], structuredContent: null });
  }

  close(): Promise<void>
  {
    this.closed = true;

    return Promise.resolve();
  }
}
