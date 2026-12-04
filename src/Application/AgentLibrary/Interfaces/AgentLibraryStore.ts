export interface AgentLibraryStore
{
  load(): Promise<string | null>;
  save(document: string, at: string): Promise<void>;
}
