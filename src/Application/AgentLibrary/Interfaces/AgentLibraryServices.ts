import type { ProjectMcpService } from "@/Application/Mcp/Interfaces/ProjectMcpService";
import type { AgentSkillsService } from "@/Application/Projects/Interfaces/AgentSkillsService";
import type { ProjectAgentResourcesService } from "@/Application/Projects/Interfaces/ProjectAgentResourcesService";

export interface AgentLibraryServices
{
  readonly library: {
    readonly skills: AgentSkillsService;
    readonly mcp: ProjectMcpService;
  };
  readonly project: {
    readonly resources: ProjectAgentResourcesService;
    readonly mcp: ProjectMcpService;
  };
  readonly counts: { readonly skills: number; readonly mcpServers: number } | null;
}
