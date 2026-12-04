import type { CallToolResult, Tool } from "@modelcontextprotocol/client";

import type { McpCallResult } from "@/Application/Mcp/Interfaces/McpCallResult";
import type { McpContentBlock } from "@/Application/Mcp/Interfaces/McpContentBlock";
import type { McpToolDescriptor } from "@/Application/Mcp/Interfaces/McpToolDescriptor";

export class McpToolResultMapper
{
  static toDescriptor(tool: Tool): McpToolDescriptor
  {
    return {
      name: tool.name,
      description: typeof tool.description === "string" ? tool.description : "",
      inputSchema: McpToolResultMapper.asRecord(tool.inputSchema) ?? { type: "object" },
      readOnly: typeof tool.annotations?.readOnlyHint === "boolean" ? tool.annotations.readOnlyHint : null,
    };
  }

  static toCallResult(result: CallToolResult): McpCallResult
  {
    const content = Array.isArray(result.content) ? result.content.map((block) => McpToolResultMapper.toBlock(block)) : [];

    return {
      isError: result.isError === true,
      content,
      structuredContent: McpToolResultMapper.asRecord(result.structuredContent ?? null),
    };
  }

  private static toBlock(block: unknown): McpContentBlock
  {
    const record = McpToolResultMapper.asRecord(block);

    if (record === null) {
      return { type: "summary", text: "[unsupported MCP content]" };
    }

    if (record["type"] === "text" && typeof record["text"] === "string") {
      return { type: "text", text: record["text"] };
    }

    if (record["type"] === "image" && typeof record["data"] === "string" && typeof record["mimeType"] === "string") {
      return { type: "image", mimeType: record["mimeType"], dataBase64: record["data"] };
    }

    const kind = typeof record["type"] === "string" ? record["type"] : "unknown";

    return { type: "summary", text: `[${kind} content is not supported]` };
  }

  private static asRecord(value: unknown): Record<string, unknown> | null
  {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
      return null;
    }

    return value as Record<string, unknown>;
  }
}
