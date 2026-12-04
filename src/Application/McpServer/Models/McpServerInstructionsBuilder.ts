import { AGENT_SYSTEM_INSTRUCTIONS } from "@/Application/Agents/Config/AgentInstructions";
import { MCP_SERVER_FILE_ACTIONS_OFF, MCP_SERVER_INSTRUCTIONS } from "../Config/McpServerInstructions";

export class McpServerInstructionsBuilder
{
  static build(fileActions = true): string
  {
    return [AGENT_SYSTEM_INSTRUCTIONS, MCP_SERVER_INSTRUCTIONS, ...(fileActions ? [] : [MCP_SERVER_FILE_ACTIONS_OFF])].join("\n\n");
  }
}
