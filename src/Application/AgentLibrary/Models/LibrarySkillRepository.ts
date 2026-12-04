import type { ProjectSkillRecord } from "@/Application/Persistence/Interfaces/ProjectSkillRecord";
import type { ProjectSkillRepository } from "@/Application/Persistence/Interfaces/ProjectSkillRepository";
import type { ProjectSkillResourceInput } from "@/Application/Persistence/Interfaces/ProjectSkillResourceInput";
import type { ProjectSkillSaveInput } from "@/Application/Persistence/Interfaces/ProjectSkillSaveInput";
import type { ProjectSkillSnapshot } from "@/Domain/Project/Interfaces/ProjectSkillSnapshot";

import type { AgentLibrary } from "./AgentLibrary";

export class LibrarySkillRepository implements ProjectSkillRepository
{
  private readonly library: AgentLibrary;

  constructor(library: AgentLibrary)
  {
    this.library = library;
  }

  list(projectId: string): Promise<readonly ProjectSkillRecord[]>
  {
    return Promise.resolve([...this.library.get().skills].sort((a, b) => a.position - b.position).map((skill) => LibrarySkillRepository.record(skill, projectId)));
  }

  async listEnabled(projectId: string): Promise<readonly ProjectSkillRecord[]>
  {
    const skills = await this.list(projectId);

    return skills.filter((skill) => skill.enabled);
  }

  async get(projectId: string, name: string): Promise<ProjectSkillRecord | null>
  {
    const skills = await this.list(projectId);

    return skills.find((skill) => skill.name === name) ?? null;
  }

  getById(id: string): Promise<ProjectSkillRecord | null>
  {
    const skill = this.library.get().skills.find((candidate) => candidate.id === id);

    return Promise.resolve(skill === undefined ? null : LibrarySkillRepository.record(skill, ""));
  }

  count(_projectId: string): Promise<number>
  {
    return Promise.resolve(this.library.get().skills.length);
  }

  save(input: ProjectSkillSaveInput, resources: readonly ProjectSkillResourceInput[]): Promise<void>
  {
    const entries = this.library.get();
    const skills = entries.skills.filter((skill) => skill.id !== input.id);

    skills.push({
      id: input.id,
      name: input.name,
      description: input.description,
      bodyMarkdown: input.bodyMarkdown,
      enabled: input.enabled,
      position: input.position,
      createdAt: input.createdAt,
      updatedAt: input.updatedAt,
      resources: resources.map((resource) => ({ relativePath: resource.relativePath, content: resource.content, contentType: resource.contentType, createdAt: resource.createdAt })),
    });

    skills.sort((a, b) => a.position - b.position);

    return this.library.update({ ...entries, skills });
  }

  setEnabled(_projectId: string, name: string, enabled: boolean, at: string): Promise<void>
  {
    const entries = this.library.get();

    return this.library.update({ ...entries, skills: entries.skills.map((skill) => skill.name === name ? { ...skill, enabled, updatedAt: at } : skill) });
  }

  delete(_projectId: string, name: string): Promise<void>
  {
    const entries = this.library.get();

    return this.library.update({ ...entries, skills: entries.skills.filter((skill) => skill.name !== name) });
  }

  isLibraryEnabled(_projectId: string): Promise<boolean>
  {
    return Promise.resolve(true);
  }

  setLibraryEnabled(_projectId: string, _enabled: boolean, _at: string): Promise<void>
  {
    return Promise.reject(new Error("the skills switch belongs to a project"));
  }

  private static record(skill: ProjectSkillSnapshot, projectId: string): ProjectSkillRecord
  {
    return {
      id: skill.id,
      projectId,
      name: skill.name,
      description: skill.description,
      bodyMarkdown: skill.bodyMarkdown,
      enabled: skill.enabled,
      position: skill.position,
      createdAt: skill.createdAt,
      updatedAt: skill.updatedAt,
    };
  }
}
