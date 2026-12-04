import type { ProjectAgentRunner } from "@/Application/Agents/Interfaces/ProjectAgentRunner";
import type { AgentInquiries } from "@/Application/Agents/Models/AgentInquiries";
import type { McpServerController } from "@/Views/Models/Chat/McpServer/McpServerController";

export interface AgentRuntimes
{
  readonly chatRunner: ProjectAgentRunner;
  readonly mcpServer: McpServerController;
  readonly inquiries: AgentInquiries;
}
