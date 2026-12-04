import type { AgentLibrary } from "@/Application/AgentLibrary/Models/AgentLibrary";
import { LibraryMcpRepository } from "@/Application/AgentLibrary/Models/LibraryMcpRepository";
import { LibrarySkillRepository } from "@/Application/AgentLibrary/Models/LibrarySkillRepository";
import { LibrarySkillResourceRepository } from "@/Application/AgentLibrary/Models/LibrarySkillResourceRepository";
import type { ProjectMcpServerRepository } from "@/Application/Persistence/Interfaces/ProjectMcpServerRepository";
import type { ProjectSkillRepository } from "@/Application/Persistence/Interfaces/ProjectSkillRepository";
import type { ProjectFileAccessor } from "@/Application/Projects/ProjectFiles/Interfaces/ProjectFileAccessor";
import { FileProjectInstructionsRepository } from "@/Application/Projects/ProjectFiles/Models/FileProjectInstructionsRepository";

import type { AgentSkillsService } from "../Interfaces/AgentSkillsService";
import type { ProjectAgentResourcesService } from "../Interfaces/ProjectAgentResourcesService";
import type { ProjectAgentResourcesServiceOptions } from "../Interfaces/ProjectAgentResourcesServiceOptions";
import { ProjectAgentInteractionSettings } from "./ProjectAgentInteractionSettings";
import { ProjectAgentResourceDiagnosticsBuilder } from "./ProjectAgentResourceDiagnosticsBuilder";
import { ProjectAgentResourceId } from "./ProjectAgentResourceId";
import { ProjectAgentRuntimeResourcesBuilder } from "./ProjectAgentRuntimeResourcesBuilder";
import { ProjectInstructionsStore } from "./ProjectInstructionsStore";
import { ProjectMcpChoiceRepository } from "./ProjectMcpChoiceRepository";
import { ProjectSkillChoiceRepository } from "./ProjectSkillChoiceRepository";
import { ProjectSkillStore } from "./ProjectSkillStore";

export class ProjectAgentResourcesServiceFactory
{
  static create(accessor: ProjectFileAccessor, library: AgentLibrary, options: ProjectAgentResourcesServiceOptions = {}): ProjectAgentResourcesService
  {
    const now = options.now ?? (() => new Date().toISOString());
    const repository = new ProjectSkillChoiceRepository(new LibrarySkillRepository(library), accessor);
    const resources = new LibrarySkillResourceRepository(library);
    const instructions = new ProjectInstructionsStore(new FileProjectInstructionsRepository(accessor), now);
    const diagnostics = new ProjectAgentResourceDiagnosticsBuilder(instructions, repository);
    const interactions = new ProjectAgentInteractionSettings(accessor);
    const runtimeResources = new ProjectAgentRuntimeResourcesBuilder({ instructions, skills: repository, resources, interactions });

    return {
      ...ProjectAgentResourcesServiceFactory.skills(repository, library, options),
      loadInstructions: (projectId) => instructions.load(projectId),
      saveInstructions: (input) => instructions.save(input),
      diagnostics: (projectId) => diagnostics.build(projectId),
      setInteractions: (projectId, change) => Promise.resolve(interactions.set(projectId, change, now())),
      runtimeResources: (projectId) => runtimeResources.build(projectId),
    };
  }

  static library(library: AgentLibrary, options: ProjectAgentResourcesServiceOptions = {}): AgentSkillsService
  {
    return ProjectAgentResourcesServiceFactory.skills(new LibrarySkillRepository(library), library, options);
  }

  static mcpRepository(accessor: ProjectFileAccessor, library: AgentLibrary): ProjectMcpServerRepository
  {
    return new ProjectMcpChoiceRepository(new LibraryMcpRepository(library), accessor);
  }

  static libraryMcpRepository(library: AgentLibrary): ProjectMcpServerRepository
  {
    return new LibraryMcpRepository(library);
  }

  private static skills(repository: ProjectSkillRepository, library: AgentLibrary, options: ProjectAgentResourcesServiceOptions): AgentSkillsService
  {
    const now = options.now ?? (() => new Date().toISOString());
    const newId = options.newId ?? (() => ProjectAgentResourceId.create());
    const skills = new ProjectSkillStore(repository, new LibrarySkillResourceRepository(library), now, newId);

    return {
      listSkills: (scopeId) => skills.list(scopeId),
      loadSkill: (scopeId, name) => skills.load(scopeId, name),
      saveSkill: (scopeId, draft) => skills.save(scopeId, draft),
      deleteSkill: (scopeId, name) => skills.delete(scopeId, name),
      setSkillEnabled: (scopeId, name, enabled) => skills.setEnabled(scopeId, name, enabled),
      duplicateSkill: (scopeId, name) => skills.duplicate(scopeId, name),
      isSkillsEnabled: (scopeId) => skills.isLibraryEnabled(scopeId),
      setSkillsEnabled: (scopeId, enabled) => skills.setLibraryEnabled(scopeId, enabled),
    };
  }
}
