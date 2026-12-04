import type { AgentLibraryStore } from "@/Application/AgentLibrary/Interfaces/AgentLibraryStore";

export class InMemoryAgentLibraryStore implements AgentLibraryStore
{
  document: string | null = null;

  load(): Promise<string | null>
  {
    return Promise.resolve(this.document);
  }

  save(document: string): Promise<void>
  {
    this.document = document;

    return Promise.resolve();
  }
}
