import type { ProjectSkillResourceRecord } from "@/Application/Persistence/Interfaces/ProjectSkillResourceRecord";
import type { ProjectSkillResourceRepository } from "@/Application/Persistence/Interfaces/ProjectSkillResourceRepository";

import type { AgentLibrary } from "./AgentLibrary";

export class LibrarySkillResourceRepository implements ProjectSkillResourceRepository
{
  private readonly library: AgentLibrary;

  constructor(library: AgentLibrary)
  {
    this.library = library;
  }

  list(skillId: string): Promise<readonly ProjectSkillResourceRecord[]>
  {
    const skill = this.library.get().skills.find((candidate) => candidate.id === skillId);

    return Promise.resolve((skill?.resources ?? []).map((resource) => ({ ...resource, id: `${skillId}:${resource.relativePath}`, skillId })));
  }

  async get(skillId: string, relativePath: string): Promise<ProjectSkillResourceRecord | null>
  {
    const resources = await this.list(skillId);

    return resources.find((resource) => resource.relativePath === relativePath) ?? null;
  }

  async count(skillId: string): Promise<number>
  {
    const resources = await this.list(skillId);

    return resources.length;
  }
}
