import type { AgentTool } from "@earendil-works/pi-agent-core";

import type { PiAgentTool } from "@/Application/Agents/Pi/Types/PiAgentTool";

import type { McpCallResult } from "../Interfaces/McpCallResult";
import type { McpToolBinding } from "../Interfaces/McpToolBinding";
import type { McpToolDetails } from "../Types/McpToolDetails";
import { McpContentConverter } from "./McpContentConverter";

export class McpToolAdapter
{
  static toAgentTools(bindings: readonly McpToolBinding[]): readonly PiAgentTool[]
  {
    return bindings.map((binding) => McpToolAdapter.toAgentTool(binding));
  }

  private static toAgentTool(binding: McpToolBinding): AgentTool
  {
    return {
      name: binding.modelName,
      label: `${binding.serverDisplayName}: ${binding.toolName}`,
      description: binding.description,
      parameters: binding.inputSchema,
      execute: async (_toolCallId, parameters, signal) => {
        const args = McpToolAdapter.asArguments(parameters);
        const result = await binding.call(args, signal);

        if (result.isError) {
          throw new Error(McpToolAdapter.errorText(result) || `MCP tool '${binding.toolName}' failed`);
        }

        const conversion = McpContentConverter.toPiContent(result);

        const details: McpToolDetails = {
          mcp: {
            serverId: binding.serverId,
            serverDisplayName: binding.serverDisplayName,
            toolName: binding.toolName,
            status: "completed",
            summary: conversion.summary,
            truncated: conversion.truncated,
            readOnly: binding.readOnly,
          },
        };

        return { content: [...conversion.content], details };
      },
    };
  }

  private static asArguments(parameters: unknown): Readonly<Record<string, unknown>>
  {
    if (typeof parameters === "object" && parameters !== null && !Array.isArray(parameters)) {
      return parameters as Record<string, unknown>;
    }

    return {};
  }

  private static errorText(result: McpCallResult): string
  {
    return result.content
      .filter((block): block is { readonly type: "text"; readonly text: string } => block.type === "text")
      .map((block) => block.text)
      .join("\n")
      .slice(0, 1_000);
  }
}
