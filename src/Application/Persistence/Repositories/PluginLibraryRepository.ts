import type { PluginLibraryRepositoryLike } from "@/Application/Plugins/Interfaces/PluginLibraryRepositoryLike";
import type { PluginLibrarySound } from "@/Application/Plugins/Interfaces/PluginLibrarySound";
import type { SqlRow } from "@/Application/Ports/Types/SqlRow";
import type { SqlValue } from "@/Application/Ports/Types/SqlValue";
import { PluginArticulationMapCodec } from "@/Domain/Plugins/Models/PluginArticulationMapCodec";
import { PlayableKeyRange } from "@/Domain/Project/Models/PlayableKeyRange";
import type { PluginArticulationMap } from "@/Domain/Project/Types/PluginArticulationMap";

import { PersistenceErrorMapper } from "../Errors/PersistenceErrorMapper";
import type { RepositoryContext } from "../Interfaces/RepositoryContext";

export class PluginLibraryRepository implements PluginLibraryRepositoryLike
{
  private readonly context: RepositoryContext;

  constructor(context: RepositoryContext)
  {
    this.context = context;
  }

  async load(): Promise<{ readonly sounds: readonly PluginLibrarySound[]; readonly maps: ReadonlyMap<string, PluginArticulationMap> }>
  {
    const { port, assertUsable } = this.context;

    assertUsable();

    try {
      const sounds = await port.select(`SELECT * FROM plugin_library_sounds ORDER BY name`);
      const maps = await port.select(`SELECT * FROM plugin_articulation_maps ORDER BY plugin_id`);

      return {
        sounds: sounds.flatMap((row) => PluginLibraryRepository.readable(() => PluginLibraryRepository.sound(row))),
        maps: new Map(maps.flatMap((row) => PluginLibraryRepository.readable(() => [String(row["plugin_id"]), PluginArticulationMapCodec.decode(JSON.parse(String(row["map_json"])))] as const))),
      };
    } catch (error) {
      throw PersistenceErrorMapper.toPersistenceError(error);
    }
  }

  async put(sound: PluginLibrarySound): Promise<void>
  {
    await this.write(
      `INSERT OR REPLACE INTO plugin_library_sounds (id, name, description, plugin_id, plugin_name, plugin_version, origin_json, params_json, state_sha256, articulations_json, playable_range_json, macros_json, source, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        sound.id,
        sound.name,
        sound.description,
        sound.pluginId,
        sound.pluginName,
        sound.pluginVersion,
        sound.origin === null ? null : JSON.stringify(sound.origin),
        JSON.stringify(sound.params),
        sound.stateSha256,
        sound.articulations === null ? null : JSON.stringify(sound.articulations),
        sound.playableRange === undefined ? null : JSON.stringify(sound.playableRange),
        JSON.stringify(sound.macros),
        sound.source,
        sound.updatedAt,
      ],
    );
  }

  async remove(id: string): Promise<void>
  {
    await this.write(`DELETE FROM plugin_library_sounds WHERE id = ?`, [id]);
  }

  async stateHashes(): Promise<readonly string[]>
  {
    const { port, assertUsable } = this.context;

    assertUsable();

    try {
      const rows = await port.select(`SELECT DISTINCT state_sha256 FROM plugin_library_sounds WHERE state_sha256 IS NOT NULL`);

      return rows.map((row) => String(row["state_sha256"]));
    } catch (error) {
      throw PersistenceErrorMapper.toPersistenceError(error);
    }
  }

  async putMap(pluginId: string, map: PluginArticulationMap | null): Promise<void>
  {
    if (map === null) {
      await this.write(`DELETE FROM plugin_articulation_maps WHERE plugin_id = ?`, [pluginId]);

      return;
    }

    await this.write(`INSERT OR REPLACE INTO plugin_articulation_maps (plugin_id, map_json, updated_at) VALUES (?, ?, ?)`, [pluginId, JSON.stringify(map), new Date().toISOString()]);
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

  private static readable<T>(read: () => T): T[]
  {
    try {
      return [read()];
    } catch {
      return [];
    }
  }

  private static sound(row: SqlRow): PluginLibrarySound
  {
    const text = (value: unknown): string | null => (typeof value === "string" ? value : null);
    const articulations = text(row["articulations_json"]);
    const origin = text(row["origin_json"]);
    const range = text(row["playable_range_json"]);
    const playableRange = range === null ? null : (PluginLibraryRepository.readable(() => PlayableKeyRange.read(JSON.parse(range)))[0] ?? null);

    return {
      id: String(row["id"]),
      name: String(row["name"]),
      description: String(row["description"]),
      pluginId: String(row["plugin_id"]),
      pluginName: String(row["plugin_name"]),
      pluginVersion: String(row["plugin_version"]),
      origin: origin === null ? null : JSON.parse(origin) as PluginLibrarySound["origin"],
      params: JSON.parse(String(row["params_json"])) as PluginLibrarySound["params"],
      stateSha256: text(row["state_sha256"]),
      articulations: articulations === null ? null : (PluginLibraryRepository.readable(() => PluginArticulationMapCodec.decode(JSON.parse(articulations)))[0] ?? null),
      ...(playableRange === null ? {} : { playableRange }),
      macros: JSON.parse(String(row["macros_json"])) as PluginLibrarySound["macros"],
      source: text(row["source"]),
      updatedAt: String(row["updated_at"]),
    };
  }
}
