import { McpToolName } from "@/Application/Mcp/Models/McpToolName";
import { AGENT_TOOL_NAMES, CHAT_ONLY_TOOL_NAMES, MCP_SERVER_ONLY_TOOL_NAMES, PROJECT_SKILL_TOOL_NAMES } from "../Config/AgentToolNames";

export class AgentToolAllowlist
{
  static assertNoForbidden(toolNames: readonly string[]): void
  {
    const allowed = new Set<string>([...AGENT_TOOL_NAMES, ...PROJECT_SKILL_TOOL_NAMES, ...MCP_SERVER_ONLY_TOOL_NAMES, ...CHAT_ONLY_TOOL_NAMES]);

    for (const name of toolNames) {
      if (!allowed.has(name) && !McpToolName.isNamespaced(name)) {
        throw new Error(`tool '${name}' is not an allowed NoDAW tool`);
      }
    }
  }
}
