import type { ProjectSkill } from "./ProjectSkill";
import type { ProjectSkillDraft } from "./ProjectSkillDraft";
import type { ProjectSkillSummary } from "./ProjectSkillSummary";

export interface AgentSkillsService
{
  listSkills(scopeId: string): Promise<readonly ProjectSkillSummary[]>;
  loadSkill(scopeId: string, name: string): Promise<ProjectSkill | null>;
  saveSkill(scopeId: string, draft: ProjectSkillDraft): Promise<readonly ProjectSkillSummary[]>;
  deleteSkill(scopeId: string, name: string): Promise<readonly ProjectSkillSummary[]>;
  setSkillEnabled(scopeId: string, name: string, enabled: boolean): Promise<readonly ProjectSkillSummary[]>;
  duplicateSkill(scopeId: string, name: string): Promise<readonly ProjectSkillSummary[]>;
  isSkillsEnabled(scopeId: string): Promise<boolean>;
  setSkillsEnabled(scopeId: string, enabled: boolean): Promise<boolean>;
}
