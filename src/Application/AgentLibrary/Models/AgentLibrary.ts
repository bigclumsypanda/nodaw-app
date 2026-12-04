import { MCP_MAX_SERVERS_PER_PROJECT } from "@/Application/Mcp/Config/McpConfig";
import { ProjectAgentConfigurationDecoder } from "@/Application/Projects/ProjectFiles/Models/ProjectAgentConfigurationDecoder";
import { ProjectFieldReader } from "@/Application/Projects/ProjectFiles/Models/ProjectFieldReader";
import type { AgentLibraryEntries } from "@/Domain/Project/Interfaces/AgentLibraryEntries";

import { AGENT_LIBRARY_DOCUMENT_VERSION, EMPTY_AGENT_LIBRARY as EMPTY } from "../Config/AgentLibraryConfig";
import type { AgentLibraryStore } from "../Interfaces/AgentLibraryStore";

export class AgentLibrary
{
  private readonly store: AgentLibraryStore;
  private readonly now: () => string;
  private readonly listeners = new Set<() => void>();
  private entries: AgentLibraryEntries = EMPTY;
  private revisionValue = 0;
  private writes: Promise<void> = Promise.resolve();

  constructor(store: AgentLibraryStore, now: () => string = () => new Date().toISOString())
  {
    this.store = store;
    this.now = now;
  }

  get revision(): number
  {
    return this.revisionValue;
  }

  get(): AgentLibraryEntries
  {
    return this.entries;
  }

  async load(): Promise<void>
  {
    const text = await this.store.load();

    this.replace(text === null ? EMPTY : AgentLibrary.decode(text) ?? EMPTY);
  }

  subscribe(listener: () => void): () => void
  {
    this.listeners.add(listener);

    return () => {
      this.listeners.delete(listener);
    };
  }

  update(next: AgentLibraryEntries): Promise<void>
  {
    const checked = AgentLibrary.decode(AgentLibrary.encode(next));

    if (checked === null) {
      return Promise.reject(new Error("the agent library refused the change"));
    }

    this.replace(checked);

    const write = this.writes.then(() => this.store.save(AgentLibrary.encode(checked), this.now()));

    this.writes = write.catch(() => undefined);

    return write;
  }

  async adopt(carried: AgentLibraryEntries): Promise<void>
  {
    const skills = carried.skills.filter((skill) => !this.entries.skills.some((held) => held.id === skill.id || held.name === skill.name));
    const servers = carried.mcpServers.filter((server) => !this.entries.mcpServers.some((held) => held.id === server.id || held.stableKey === server.stableKey));
    const room = Math.max(0, MCP_MAX_SERVERS_PER_PROJECT - this.entries.mcpServers.length);

    if (skills.length === 0 && servers.length === 0) {
      return;
    }

    const offset = this.entries.skills.length;

    await this.update({
      skills: [...this.entries.skills, ...skills.map((skill, index) => ({ ...skill, position: offset + index }))],
      mcpServers: [...this.entries.mcpServers, ...servers.slice(0, room)],
    });
  }

  private replace(entries: AgentLibraryEntries): void
  {
    this.entries = entries;
    this.revisionValue += 1;

    for (const listener of this.listeners) {
      listener();
    }
  }

  private static encode(entries: AgentLibraryEntries): string
  {
    return JSON.stringify({ version: AGENT_LIBRARY_DOCUMENT_VERSION, skills: entries.skills, mcpServers: entries.mcpServers });
  }

  private static decode(text: string): AgentLibraryEntries | null
  {
    try {
      const document = ProjectFieldReader.object(JSON.parse(text) as unknown, ["version", "skills", "mcpServers"]);

      if (document["version"] !== AGENT_LIBRARY_DOCUMENT_VERSION) {
        return null;
      }

      return ProjectAgentConfigurationDecoder.entries(document["skills"], document["mcpServers"], MCP_MAX_SERVERS_PER_PROJECT);
    } catch {
      return null;
    }
  }
}
