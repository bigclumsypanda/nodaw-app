import { OPTIONAL_BOOLEAN } from "@/Application/Agents/Config/ToolSchemaFragments";
import type { NoDawBoundTool } from "@/Application/Agents/Interfaces/NoDawBoundTool";
import { AgentToolValidation } from "@/Application/Agents/Tools/AgentToolValidation";

import { MCP_PROJECT_CONTEXT_TOOL_NAME } from "../Config/McpServerConfig";
import { McpServerInstructionsBuilder } from "./McpServerInstructionsBuilder";

export class McpProjectContextTool
{
  static bind(describe: (remote: boolean) => Promise<string>): NoDawBoundTool
  {
    const definition = AgentToolValidation.defineReadTool({
      name: MCP_PROJECT_CONTEXT_TOOL_NAME,
      description:
        "Read the open NoDAW project, its instructions and enabled skills, and the studio on this computer (what is installed, where to put new sounds). Call first; guidelines are included by default.",
      inputSchema: AgentToolValidation.objectSchema({ includeGuidelines: OPTIONAL_BOOLEAN }),
      validateFields: (input) => {
        const includeGuidelines = input["includeGuidelines"];

        if (includeGuidelines !== undefined && typeof includeGuidelines !== "boolean") {
          return "includeGuidelines must be a boolean";
        }

        return null;
      },
    });

    return {
      ...definition,
      handle: async (input, handlerContext) => {
        const context = await describe(handlerContext.remote === true);
        const text = input["includeGuidelines"] === false ? context : `${McpServerInstructionsBuilder.build()}\n\n${context}`;

        return { ok: true as const, summary: text };
      },
    };
  }
}
