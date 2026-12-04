import type { AgentProjectResources } from "@/Application/Agents/Interfaces/AgentProjectResources";
import type { ProjectAgentInteractions } from "@/Domain/Project/Interfaces/ProjectAgentInteractions";

import type { AgentSkillsService } from "./AgentSkillsService";
import type { ProjectAgentResourceDiagnostics } from "./ProjectAgentResourceDiagnostics";
import type { ProjectInstructions } from "./ProjectInstructions";

export interface ProjectAgentResourcesService extends AgentSkillsService
{
  loadInstructions(projectId: string): Promise<ProjectInstructions>;
  saveInstructions(input: {
    readonly projectId: string;
    readonly markdown: string;
    readonly enabled: boolean;
  }): Promise<ProjectInstructions>;

  diagnostics(projectId: string): Promise<ProjectAgentResourceDiagnostics>;

  setInteractions(projectId: string, change: Partial<ProjectAgentInteractions>): Promise<void>;

  runtimeResources(projectId: string): Promise<AgentProjectResources>;
}
