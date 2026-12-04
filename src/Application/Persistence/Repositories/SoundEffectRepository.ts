import type { SqlRow } from "@/Application/Ports/Types/SqlRow";
import type { SqlValue } from "@/Application/Ports/Types/SqlValue";
import type { SoundEffect } from "@/Application/SoundEffects/Interfaces/SoundEffect";
import type { SoundEffectRepositoryLike } from "@/Application/SoundEffects/Interfaces/SoundEffectRepositoryLike";
import { SoundEffectSourceCodec } from "@/Application/SoundEffects/Models/SoundEffectSourceCodec";

import { PersistenceErrorMapper } from "../Errors/PersistenceErrorMapper";
import type { RepositoryContext } from "../Interfaces/RepositoryContext";

export class SoundEffectRepository implements SoundEffectRepositoryLike
{
  private readonly context: RepositoryContext;

  constructor(context: RepositoryContext)
  {
    this.context = context;
  }

  async load(): Promise<readonly SoundEffect[]>
  {
    const { port, assertUsable } = this.context;

    assertUsable();

    try {
      const rows = await port.select(`SELECT * FROM sound_effects ORDER BY created_at DESC, name`);

      return rows.flatMap((row) => SoundEffectRepository.effect(row) ?? []);
    } catch (error) {
      throw PersistenceErrorMapper.toPersistenceError(error);
    }
  }

  async put(effect: SoundEffect): Promise<void>
  {
    await this.write(`INSERT OR REPLACE INTO sound_effects (name, description, source_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?)`, [
      effect.name,
      effect.description,
      JSON.stringify(effect.source),
      effect.createdAt,
      new Date().toISOString(),
    ]);
  }

  async remove(name: string): Promise<void>
  {
    await this.write(`DELETE FROM sound_effects WHERE name = ?`, [name]);
  }

  private async write(sql: string, params: readonly SqlValue[]): Promise<void>
  {
    const { port, assertWritable, onChanged } = this.context;

    assertWritable();

    try {
      await port.execute(sql, params);
      onChanged();
    } catch (error) {
      throw PersistenceErrorMapper.toPersistenceError(error);
    }
  }

  private static effect(row: SqlRow): SoundEffect | null
  {
    let source: ReturnType<typeof SoundEffectSourceCodec.decode>;

    try {
      source = SoundEffectSourceCodec.decode(JSON.parse(String(row["source_json"])));
    } catch {
      return null;
    }

    if (source === null) {
      return null;
    }

    return { name: String(row["name"]), description: String(row["description"]), source, createdAt: String(row["created_at"]) };
  }
}
