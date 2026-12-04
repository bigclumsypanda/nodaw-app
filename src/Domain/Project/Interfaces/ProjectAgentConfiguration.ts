import type { AgentLibraryEntries } from "./AgentLibraryEntries";
import type { ProjectAgentChoice } from "./ProjectAgentChoice";
import type { ProjectAgentInteractions } from "./ProjectAgentInteractions";
import type { ProjectInstructionsSnapshot } from "./ProjectInstructionsSnapshot";

export interface ProjectAgentConfiguration
{
  readonly instructions: ProjectInstructionsSnapshot;
  readonly skillsEnabled: boolean;
  readonly skillChoices: readonly ProjectAgentChoice[];
  readonly mcpChoices: readonly ProjectAgentChoice[];
  readonly interactions: ProjectAgentInteractions;
  readonly carried?: AgentLibraryEntries;
}
