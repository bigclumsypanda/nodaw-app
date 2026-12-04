import type { LibraryMcpRepository } from "@/Application/AgentLibrary/Models/LibraryMcpRepository";
import type { ProjectMcpServerInput } from "@/Application/Persistence/Interfaces/ProjectMcpServerInput";
import type { ProjectMcpServerRecord } from "@/Application/Persistence/Interfaces/ProjectMcpServerRecord";
import type { ProjectMcpServerRepository } from "@/Application/Persistence/Interfaces/ProjectMcpServerRepository";
import type { ProjectFileAccessor } from "@/Application/Projects/ProjectFiles/Interfaces/ProjectFileAccessor";
import { ProjectAgentChoices } from "@/Domain/Project/Models/ProjectAgentChoices";

export class ProjectMcpChoiceRepository implements ProjectMcpServerRepository
{
  private readonly library: LibraryMcpRepository;
  private readonly accessor: ProjectFileAccessor;

  constructor(library: LibraryMcpRepository, accessor: ProjectFileAccessor)
  {
    this.library = library;
    this.accessor = accessor;
  }

  async list(projectId: string): Promise<readonly ProjectMcpServerRecord[]>
  {
    const servers = await this.library.list(projectId);

    return servers.map((server) => this.chosen(server));
  }

  async get(id: string): Promise<ProjectMcpServerRecord | null>
  {
    const server = await this.library.get(id);

    return server === null ? null : this.chosen({ ...server, projectId: this.accessor.get().id });
  }

  async findByKey(projectId: string, stableKey: string): Promise<ProjectMcpServerRecord | null>
  {
    const servers = await this.list(projectId);

    return servers.find((server) => server.stableKey === stableKey) ?? null;
  }

  async save(input: ProjectMcpServerInput): Promise<void>
  {
    const held = await this.library.get(input.id);
    const fallback = held?.enabled ?? input.enabled;

    await this.library.save({ ...input, enabled: fallback });

    if (this.chosen({ ...input, enabled: fallback }).enabled !== input.enabled) {
      this.choose(input.id, input.stableKey, input.enabled, input.updatedAt);
    }
  }

  async setEnabled(_projectId: string, id: string, enabled: boolean, at: string): Promise<void>
  {
    const server = await this.library.get(id);

    if (server !== null) {
      this.choose(server.id, server.stableKey, enabled, at);
    }
  }

  remove(projectId: string, id: string): Promise<void>
  {
    return this.library.remove(projectId, id);
  }

  private chosen(server: ProjectMcpServerRecord): ProjectMcpServerRecord
  {
    const choices = this.accessor.get().agentConfiguration.mcpChoices;

    return { ...server, enabled: ProjectAgentChoices.enabled(choices, server.id, server.stableKey, server.enabled) };
  }

  private choose(id: string, key: string, enabled: boolean, at: string): void
  {
    const project = this.accessor.get();
    const mcpChoices = ProjectAgentChoices.with(project.agentConfiguration.mcpChoices, id, key, enabled);

    this.accessor.update({ ...project, agentConfiguration: { ...project.agentConfiguration, mcpChoices }, updatedAt: at }, `${enabled ? "Enable" : "Disable"} MCP server ${key}`, "agent:mcp");
  }
}
