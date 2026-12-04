import type { ProjectAgentInteractions } from "@/Domain/Project/Interfaces/ProjectAgentInteractions";

import type { AgentProjectSkillCatalogEntry } from "./AgentProjectSkillCatalogEntry";
import type { AgentProjectSkillDocument } from "./AgentProjectSkillDocument";
import type { AgentProjectSkillResourceDocument } from "./AgentProjectSkillResourceDocument";

export interface AgentProjectResources
{
  readonly instructions: string;
  readonly skills: readonly AgentProjectSkillCatalogEntry[];
  readonly loadSkill: (name: string) => Promise<AgentProjectSkillDocument | null>;
  readonly readSkillResource: (skill: string, path: string) => Promise<AgentProjectSkillResourceDocument | null>;
  readonly interactions?: ProjectAgentInteractions;
}
