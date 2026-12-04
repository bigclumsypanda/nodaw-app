import type { ContentPackSummary, ContentPort, UserLibraryImport } from "@/Application/Ports/Interfaces/ContentPort";
import type { ContentProgress } from "@/Application/Ports/Interfaces/ContentProgress";

import type { UserLibraryState } from "../Interfaces/UserLibraryState";

export class UserLibraryImporter
{
  private state: UserLibraryState = { importing: null, last: null, error: null };
  private readonly listeners = new Set<() => void>();
  private cancelling = false;

  private readonly port: Pick<ContentPort, "pickLibrary" | "addLibrary" | "cancelLibraryImport" | "locateLibrary">;
  private readonly refresh: () => Promise<void>;

  constructor(port: Pick<ContentPort, "pickLibrary" | "addLibrary" | "cancelLibraryImport" | "locateLibrary">, refresh: () => Promise<void>)
  {
    this.port = port;
    this.refresh = refresh;
  }

  snapshot(): UserLibraryState
  {
    return this.state;
  }

  subscribe(listener: () => void): () => void
  {
    this.listeners.add(listener);

    return () => this.listeners.delete(listener);
  }

  async pick(kind: "folder" | "file"): Promise<void>
  {
    const source = await this.port.pickLibrary(kind);

    if (source !== null) {
      await this.add(source);
    }
  }

  async add(source: string): Promise<void>
  {
    if (this.state.importing !== null) {
      return;
    }

    await this.import(source, "user").catch(() => undefined);
  }

  async import(source: string, by: "user" | "assistant"): Promise<UserLibraryImport>
  {
    if (this.state.importing !== null) {
      throw new Error(`another library import is running (${this.state.importing.source})`);
    }

    this.update({ importing: { source, progress: null }, error: null });

    try {
      const result = await this.port.addLibrary(source, by);

      this.update({ last: { name: result.pack.name, instruments: result.pack.instruments.length, notes: result.notes } });
      await this.refresh();

      return result;
    } catch (error) {
      if (!this.cancelling) {
        this.update({ error: error instanceof Error ? error.message : String(error) });
      }

      throw error;
    } finally {
      this.cancelling = false;
      this.update({ importing: null });
    }
  }

  async cancel(): Promise<void>
  {
    if (this.state.importing !== null) {
      this.cancelling = true;
      await this.port.cancelLibraryImport();
    }
  }

  async locate(id: string): Promise<ContentPackSummary | null>
  {
    try {
      const pack = await this.port.locateLibrary(id);

      await this.refresh();

      return pack;
    } catch (error) {
      this.update({ error: error instanceof Error ? error.message : String(error) });

      return null;
    }
  }

  progress(progress: ContentProgress): void
  {
    if (progress.phase === "import" && this.state.importing !== null) {
      this.update({ importing: { ...this.state.importing, progress } });
    }
  }

  private update(patch: Partial<UserLibraryState>): void
  {
    this.state = { ...this.state, ...patch };

    for (const listener of this.listeners) {
      listener();
    }
  }
}
