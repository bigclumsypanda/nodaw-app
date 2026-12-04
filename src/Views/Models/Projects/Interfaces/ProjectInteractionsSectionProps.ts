import type { ProjectAgentResourcesService } from "@/Application/Projects/Interfaces/ProjectAgentResourcesService";
import type { ProjectAgentInteractions } from "@/Domain/Project/Interfaces/ProjectAgentInteractions";

export interface ProjectInteractionsSectionProps
{
  readonly projectId: string;
  readonly interactions: ProjectAgentInteractions;
  readonly service: Pick<ProjectAgentResourcesService, "setInteractions">;
  readonly onError: (message: string) => void;
}
