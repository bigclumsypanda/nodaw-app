import { ASSISTANT_ACTIVITY_KEPT } from "@/Application/AssistantFiles/Config/AssistantFilesConfig";
import type { AssistantActivityEntry } from "@/Application/AssistantFiles/Interfaces/AssistantActivityEntry";
import type { AssistantActivityStore } from "@/Application/AssistantFiles/Interfaces/AssistantActivityStore";

import { PersistenceErrorMapper } from "../Errors/PersistenceErrorMapper";
import type { RepositoryContext } from "../Interfaces/RepositoryContext";

export class AssistantActivityRepository implements AssistantActivityStore
{
  private readonly context: RepositoryContext;

  constructor(context: RepositoryContext)
  {
    this.context = context;
  }

  async append(projectId: string, entry: AssistantActivityEntry): Promise<void>
  {
    const { port, assertWritable, onChanged } = this.context;

    assertWritable();

    try {
      await port.execute(`INSERT INTO assistant_activity (project_id, at, tool, summary) VALUES (?, ?, ?, ?)`, [projectId, entry.at, entry.tool, entry.summary]);

      await port.execute(`DELETE FROM assistant_activity WHERE project_id = ? AND id NOT IN (SELECT id FROM assistant_activity WHERE project_id = ? ORDER BY id DESC LIMIT ?)`, [
        projectId,
        projectId,
        ASSISTANT_ACTIVITY_KEPT,
      ]);

      onChanged();
    } catch (error) {
      throw PersistenceErrorMapper.toPersistenceError(error);
    }
  }

  async list(projectId: string, limit: number): Promise<readonly AssistantActivityEntry[]>
  {
    const { port, assertUsable } = this.context;

    assertUsable();

    try {
      const rows = await port.select(`SELECT at, tool, summary FROM assistant_activity WHERE project_id = ? ORDER BY id DESC LIMIT ?`, [projectId, limit]);

      return rows.map((row) => ({ at: String(row["at"]), tool: String(row["tool"]), summary: String(row["summary"]) }));
    } catch (error) {
      throw PersistenceErrorMapper.toPersistenceError(error);
    }
  }
}
