import type { ProjectAgentInteractions } from "@/Domain/Project/Interfaces/ProjectAgentInteractions";

import type { ProjectFileAccessor } from "../ProjectFiles/Interfaces/ProjectFileAccessor";

export class ProjectAgentInteractionSettings
{
  private readonly accessor: ProjectFileAccessor;

  constructor(accessor: ProjectFileAccessor)
  {
    this.accessor = accessor;
  }

  get(projectId: string): ProjectAgentInteractions
  {
    return this.project(projectId).agentConfiguration.interactions;
  }

  set(projectId: string, change: Partial<ProjectAgentInteractions>, at: string): void
  {
    const project = this.project(projectId);
    const interactions = { ...project.agentConfiguration.interactions, ...change };
    const enabled = Object.values(change).every(Boolean);
    const label = `${enabled ? "Enable" : "Disable"} the assistant's ${change.questions === undefined ? "sound choices" : "questions"}`;

    this.accessor.update({ ...project, agentConfiguration: { ...project.agentConfiguration, interactions }, updatedAt: at }, label, "agent:interactions");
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
