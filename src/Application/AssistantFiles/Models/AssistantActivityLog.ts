import type { AssistantActivityEntry } from "../Interfaces/AssistantActivityEntry";
import type { AssistantActivityStore } from "../Interfaces/AssistantActivityStore";

export class AssistantActivityLog
{
  private readonly store: AssistantActivityStore | null;
  private readonly now: () => string;
  private readonly listeners = new Set<(projectId: string, entry: AssistantActivityEntry) => void>();

  constructor(store: AssistantActivityStore | null, now: () => string = () => new Date().toISOString())
  {
    this.store = store;
    this.now = now;
  }

  async record(projectId: string, tool: string, summary: string): Promise<void>
  {
    const entry: AssistantActivityEntry = { at: this.now(), tool, summary };

    await this.store?.append(projectId, entry).catch(() => undefined);

    for (const listener of this.listeners) {
      listener(projectId, entry);
    }
  }

  async list(projectId: string, limit: number): Promise<readonly AssistantActivityEntry[]>
  {
    return this.store === null ? [] : this.store.list(projectId, limit).catch(() => []);
  }

  subscribe(listener: (projectId: string, entry: AssistantActivityEntry) => void): () => void
  {
    this.listeners.add(listener);

    return () => this.listeners.delete(listener);
  }
}
