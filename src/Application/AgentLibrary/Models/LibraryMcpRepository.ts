import type { ProjectMcpServerInput } from "@/Application/Persistence/Interfaces/ProjectMcpServerInput";
import type { ProjectMcpServerRecord } from "@/Application/Persistence/Interfaces/ProjectMcpServerRecord";
import type { ProjectMcpServerRepository } from "@/Application/Persistence/Interfaces/ProjectMcpServerRepository";

import type { AgentLibrary } from "./AgentLibrary";

// Only public configuration and `secretRef` are kept; secrets stay in the secure store.
export class LibraryMcpRepository implements ProjectMcpServerRepository
{
  private readonly library: AgentLibrary;

  constructor(library: AgentLibrary)
  {
    this.library = library;
  }

  list(projectId: string): Promise<readonly ProjectMcpServerRecord[]>
  {
    return Promise.resolve([...this.library.get().mcpServers].sort((a, b) => a.stableKey.localeCompare(b.stableKey)).map((server) => ({ ...server, projectId })));
  }

  get(id: string): Promise<ProjectMcpServerRecord | null>
  {
    const server = this.library.get().mcpServers.find((candidate) => candidate.id === id);

    return Promise.resolve(server === undefined ? null : { ...server, projectId: "" });
  }

  async findByKey(projectId: string, stableKey: string): Promise<ProjectMcpServerRecord | null>
  {
    const servers = await this.list(projectId);

    return servers.find((server) => server.stableKey === stableKey) ?? null;
  }

  save(input: ProjectMcpServerInput): Promise<void>
  {
    const entries = this.library.get();
    const { projectId: _scope, ...server } = input;

    return this.library.update({ ...entries, mcpServers: [...entries.mcpServers.filter((held) => held.id !== input.id), { ...server, deniedTools: [...server.deniedTools] }] });
  }

  setEnabled(_projectId: string, id: string, enabled: boolean, at: string): Promise<void>
  {
    const entries = this.library.get();

    return this.library.update({ ...entries, mcpServers: entries.mcpServers.map((server) => server.id === id ? { ...server, enabled, updatedAt: at } : server) });
  }

  remove(_projectId: string, id: string): Promise<void>
  {
    const entries = this.library.get();

    return this.library.update({ ...entries, mcpServers: entries.mcpServers.filter((server) => server.id !== id) });
  }
}
