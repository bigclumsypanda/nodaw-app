import type { AgentTool } from "@earendil-works/pi-agent-core";

import type { NoDawToolKind } from "../../Types/NoDawToolKind";

export interface PiAgentTool extends AgentTool
{
  // Absent for remote MCP tools, which the claim guard counts as mutating.
  readonly kind?: NoDawToolKind;
}
