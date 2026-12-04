import type { ImageContent, TextContent } from "@earendil-works/pi-ai";

import type { NoDawBoundTool } from "../../Interfaces/NoDawBoundTool";
import type { NoDawToolExecutor } from "../../Interfaces/NoDawToolExecutor";
import { ToolResultContentBuilder } from "../../Tools/ToolResultContentBuilder";
import type { NoDawToolOutcome } from "../../Types/NoDawToolOutcome";
import { PI_TOOL_LABELS } from "../Config/PiToolLabels";
import type { PiAgentTool } from "../Types/PiAgentTool";
import { PiToolArgumentNormalizer } from "./PiToolArgumentNormalizer";

export class PiToolAdapter
{
  static toAgentTools(tools: readonly NoDawBoundTool[], executor: NoDawToolExecutor): readonly PiAgentTool[]
  {
    return tools.map((tool) => PiToolAdapter.toAgentTool(tool, executor));
  }

  private static toAgentTool(tool: NoDawBoundTool, executor: NoDawToolExecutor): PiAgentTool
  {
    return {
      name: tool.name,
      kind: tool.kind,
      label: PI_TOOL_LABELS[tool.name] ?? tool.name,
      description: tool.description,
      parameters: tool.inputSchema,
      prepareArguments: (args) => PiToolArgumentNormalizer.normalize(args, tool.inputSchema),
      ...(tool.kind === "mutation" ? { executionMode: "sequential" as const } : {}),
      execute: async (toolCallId, parameters, signal) => {
        const outcome = await executor.execute(tool.name, parameters, toolCallId, signal);

        if (!outcome.ok) {
          throw new Error(outcome.error);
        }

        return PiToolAdapter.success(outcome);
      },
    };
  }

  private static success(outcome: Extract<NoDawToolOutcome, { ok: true }>): {
    readonly content: (TextContent | ImageContent)[];
    readonly details: unknown;
  }
  {
    return {
      content: ToolResultContentBuilder.build(outcome).map((block) => {
        if (block.type === "audio") {
          return {
            type: "text" as const,
            text: `[rendered audio: ${block.mimeType}, ${Math.round((block.data.length * 3) / 4 / 1024)} KiB]`,
          };
        }

        return { ...block };
      }),
      details: outcome.summary === undefined ? {} : { summary: outcome.summary },
    };
  }
}
