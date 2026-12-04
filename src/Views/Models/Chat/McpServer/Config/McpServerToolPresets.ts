import { MCP_SERVER_TOOL_GROUPS } from "./McpServerToolGroups";

export const MCP_SERVER_TOOL_CATALOGUE: readonly string[] = MCP_SERVER_TOOL_GROUPS.flatMap((group) => group.tools);
