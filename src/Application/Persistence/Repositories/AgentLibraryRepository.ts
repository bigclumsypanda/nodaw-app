import type { AgentLibraryStore } from "@/Application/AgentLibrary/Interfaces/AgentLibraryStore";

import { PersistenceErrorMapper } from "../Errors/PersistenceErrorMapper";
import type { RepositoryContext } from "../Interfaces/RepositoryContext";
import { SqlRowReader } from "../Models/SqlRowReader";

export class AgentLibraryRepository implements AgentLibraryStore
{
  private readonly context: RepositoryContext;

  constructor(context: RepositoryContext)
  {
    this.context = context;
  }

  async load(): Promise<string | null>
  {
    const { port, assertUsable } = this.context;

    assertUsable();

    try {
      const rows = await port.select(`SELECT document FROM agent_library WHERE id = 'library'`, []);

      return rows.length === 0 ? null : SqlRowReader.requiredText(rows[0]!["document"], "document");
    } catch (error) {
      throw PersistenceErrorMapper.toPersistenceError(error);
    }
  }

  async save(document: string, at: string): Promise<void>
  {
    const { port, assertWritable, onChanged } = this.context;

    assertWritable();

    try {
      await port.execute(
        `
          INSERT INTO agent_library (id, document, updated_at) VALUES ('library', ?, ?)
          ON CONFLICT(id) DO UPDATE SET document = excluded.document, updated_at = excluded.updated_at
          `,
        [document, at],
      );

      onChanged();
    } catch (error) {
      throw PersistenceErrorMapper.toPersistenceError(error);
    }
  }
}
