import type { ProjectMcpServerSnapshot } from "./ProjectMcpServerSnapshot";
import type { ProjectSkillSnapshot } from "./ProjectSkillSnapshot";

export interface AgentLibraryEntries
{
  readonly skills: readonly ProjectSkillSnapshot[];
  readonly mcpServers: readonly ProjectMcpServerSnapshot[];
}
