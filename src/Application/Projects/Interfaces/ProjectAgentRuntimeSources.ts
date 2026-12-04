import type { ProjectSkillRepository } from "@/Application/Persistence/Interfaces/ProjectSkillRepository";
import type { ProjectSkillResourceRepository } from "@/Application/Persistence/Interfaces/ProjectSkillResourceRepository";

import type { ProjectAgentInteractionSettings } from "../AgentResources/ProjectAgentInteractionSettings";
import type { ProjectInstructionsStore } from "../AgentResources/ProjectInstructionsStore";

export interface ProjectAgentRuntimeSources
{
  readonly instructions: ProjectInstructionsStore;
  readonly skills: ProjectSkillRepository;
  readonly resources: ProjectSkillResourceRepository;
  readonly interactions: ProjectAgentInteractionSettings;
}
