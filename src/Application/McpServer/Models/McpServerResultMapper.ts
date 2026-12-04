import type { NoDawBoundTool } from "@/Application/Agents/Interfaces/NoDawBoundTool";
import { ToolResultContentBuilder } from "@/Application/Agents/Tools/ToolResultContentBuilder";
import type { NoDawToolOutcome } from "@/Application/Agents/Types/NoDawToolOutcome";

import type { McpServerCallResult } from "../Interfaces/McpServerCallResult";
import type { McpServerToolDescriptor } from "../Interfaces/McpServerToolDescriptor";

export class McpServerResultMapper
{
  static toDescriptor(tool: NoDawBoundTool): McpServerToolDescriptor
  {
    const isMutation = tool.kind === "mutation";

    return {
      name: tool.name,
      description: tool.description,
      inputSchema: tool.inputSchema,
      annotations: {
        readOnlyHint: !isMutation,
        destructiveHint: isMutation && tool.hints?.destructive === true,
        ...(tool.hints?.openWorld === true ? { openWorldHint: true } : {}),
      },
    };
  }

  static toCallResult(outcome: NoDawToolOutcome): McpServerCallResult
  {
    if (!outcome.ok) {
      return McpServerResultMapper.error(outcome.error);
    }

    return { content: ToolResultContentBuilder.build(outcome), isError: false };
  }

  static error(message: string): McpServerCallResult
  {
    return { content: [{ type: "text", text: message }], isError: true };
  }
}
