import type { LibrarySkillRepository } from "@/Application/AgentLibrary/Models/LibrarySkillRepository";
import type { ProjectSkillRecord } from "@/Application/Persistence/Interfaces/ProjectSkillRecord";
import type { ProjectSkillRepository } from "@/Application/Persistence/Interfaces/ProjectSkillRepository";
import type { ProjectSkillResourceInput } from "@/Application/Persistence/Interfaces/ProjectSkillResourceInput";
import type { ProjectSkillSaveInput } from "@/Application/Persistence/Interfaces/ProjectSkillSaveInput";
import type { ProjectFileAccessor } from "@/Application/Projects/ProjectFiles/Interfaces/ProjectFileAccessor";
import { ProjectAgentChoices } from "@/Domain/Project/Models/ProjectAgentChoices";

export class ProjectSkillChoiceRepository implements ProjectSkillRepository
{
  private readonly library: LibrarySkillRepository;
  private readonly accessor: ProjectFileAccessor;

  constructor(library: LibrarySkillRepository, accessor: ProjectFileAccessor)
  {
    this.library = library;
    this.accessor = accessor;
  }

  async list(projectId: string): Promise<readonly ProjectSkillRecord[]>
  {
    const choices = this.project(projectId).agentConfiguration.skillChoices;
    const skills = await this.library.list(projectId);

    return skills.map((skill) => ({ ...skill, enabled: ProjectAgentChoices.enabled(choices, skill.id, skill.name, skill.enabled) }));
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

  async getById(id: string): Promise<ProjectSkillRecord | null>
  {
    const project = this.accessor.get();
    const skills = await this.list(project.id);

    return skills.find((skill) => skill.id === id) ?? null;
  }

  count(projectId: string): Promise<number>
  {
    return this.library.count(projectId);
  }

  async save(input: ProjectSkillSaveInput, resources: readonly ProjectSkillResourceInput[]): Promise<void>
  {
    const held = await this.library.getById(input.id);
    const fallback = held?.enabled ?? input.enabled;

    await this.library.save({ ...input, enabled: fallback }, resources);

    const project = this.project(input.projectId);

    if (ProjectAgentChoices.enabled(project.agentConfiguration.skillChoices, input.id, input.name, fallback) !== input.enabled) {
      this.choose(input.id, input.name, input.enabled, input.updatedAt);
    }
  }

  async setEnabled(projectId: string, name: string, enabled: boolean, at: string): Promise<void>
  {
    this.project(projectId);

    const skill = await this.library.get(projectId, name);

    if (skill !== null) {
      this.choose(skill.id, skill.name, enabled, at);
    }
  }

  delete(projectId: string, name: string): Promise<void>
  {
    return this.library.delete(projectId, name);
  }

  isLibraryEnabled(projectId: string): Promise<boolean>
  {
    return Promise.resolve(this.project(projectId).agentConfiguration.skillsEnabled);
  }

  setLibraryEnabled(projectId: string, enabled: boolean, at: string): Promise<void>
  {
    const project = this.project(projectId);

    this.accessor.update({ ...project, agentConfiguration: { ...project.agentConfiguration, skillsEnabled: enabled }, updatedAt: at }, `${enabled ? "Enable" : "Disable"} skills`, "agent:skills");

    return Promise.resolve();
  }

  private choose(id: string, name: string, enabled: boolean, at: string): void
  {
    const project = this.accessor.get();
    const skillChoices = ProjectAgentChoices.with(project.agentConfiguration.skillChoices, id, name, enabled);

    this.accessor.update({ ...project, agentConfiguration: { ...project.agentConfiguration, skillChoices }, updatedAt: at }, `${enabled ? "Enable" : "Disable"} skill ${name}`, "agent:skills");
  }

  private project(projectId: string): ReturnType<ProjectFileAccessor["get"]>
  {
    const project = this.accessor.get();

    if (project.id !== projectId) {
      throw new Error("project identity does not match the open project file");
    }

    return project;
  }
}
