import type { AgentProjectResources } from "@/Application/Agents/Interfaces/AgentProjectResources";
import type { AgentProjectSkillDocument } from "@/Application/Agents/Interfaces/AgentProjectSkillDocument";
import type { AgentProjectSkillResourceDocument } from "@/Application/Agents/Interfaces/AgentProjectSkillResourceDocument";
import type { ProjectSkillRecord } from "@/Application/Persistence/Interfaces/ProjectSkillRecord";
import type { ProjectSkillRepository } from "@/Application/Persistence/Interfaces/ProjectSkillRepository";
import type { ProjectSkillResourceRepository } from "@/Application/Persistence/Interfaces/ProjectSkillResourceRepository";
import { Utf8Text } from "@/Shared/Lib/Models/Utf8Text";

import { MAX_SKILL_RESOURCE_BYTES, MAX_SKILL_RESOURCE_COUNT } from "../Config/AgentResourceConfig";
import type { ProjectAgentRuntimeSources } from "../Interfaces/ProjectAgentRuntimeSources";
import type { ProjectAgentInteractionSettings } from "./ProjectAgentInteractionSettings";
import type { ProjectInstructionsStore } from "./ProjectInstructionsStore";
import { SkillResourcePathValidator } from "./SkillResourcePathValidator";

export class ProjectAgentRuntimeResourcesBuilder
{
  private readonly instructions: ProjectInstructionsStore;
  private readonly skills: ProjectSkillRepository;
  private readonly resources: ProjectSkillResourceRepository;
  private readonly interactions: ProjectAgentInteractionSettings;

  constructor(sources: ProjectAgentRuntimeSources)
  {
    this.instructions = sources.instructions;
    this.skills = sources.skills;
    this.resources = sources.resources;
    this.interactions = sources.interactions;
  }

  async build(projectId: string): Promise<AgentProjectResources>
  {
    const instructions = await this.instructions.load(projectId);
    const libraryEnabled = await this.skills.isLibraryEnabled(projectId);
    const enabled = libraryEnabled ? await this.skills.listEnabled(projectId) : [];

    return {
      instructions: instructions.enabled ? instructions.markdown : "",
      skills: enabled.map((record) => ({ name: record.name, description: record.description })),
      loadSkill: (name) => this.loadSkill(projectId, name),
      readSkillResource: (skill, path) => this.readResource(projectId, skill, path),
      interactions: this.interactions.get(projectId),
    };
  }

  private async enabledSkill(projectId: string, name: string): Promise<ProjectSkillRecord | null>
  {
    const [libraryEnabled, record] = await Promise.all([this.skills.isLibraryEnabled(projectId), this.skills.get(projectId, name)]);

    return libraryEnabled && record !== null && record.enabled ? record : null;
  }

  private async loadSkill(projectId: string, name: string): Promise<AgentProjectSkillDocument | null>
  {
    const record = await this.enabledSkill(projectId, name);

    if (record === null) {
      return null;
    }

    const resources = await this.resources.list(record.id);

    return {
      name: record.name,
      description: record.description,
      body: record.bodyMarkdown,
      resources: resources
        .slice(0, MAX_SKILL_RESOURCE_COUNT)
        .map((resource) => ({ path: resource.relativePath, contentType: resource.contentType })),
    };
  }

  private async readResource(projectId: string, skill: string, path: string): Promise<AgentProjectSkillResourceDocument | null>
  {
    const record = await this.enabledSkill(projectId, skill);

    if (record === null) {
      return null;
    }

    if (!SkillResourcePathValidator.isSafe(path)) {
      return null;
    }

    const resource = await this.resources.get(record.id, path);

    if (resource === null) {
      return null;
    }

    return {
      path: resource.relativePath,
      contentType: resource.contentType,
      content: Utf8Text.truncateToBytes(resource.content, MAX_SKILL_RESOURCE_BYTES),
    };
  }
}
