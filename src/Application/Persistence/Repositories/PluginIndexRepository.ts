import type { IndexedPlugin } from "@/Application/Plugins/Interfaces/IndexedPlugin";
import type { IndexedPreset } from "@/Application/Plugins/Interfaces/IndexedPreset";
import type { PresetMeasureFailure } from "@/Application/Plugins/Interfaces/PresetMeasureFailure";
import type { PresetFile } from "@/Application/Plugins/Types/PresetFile";
import type { PluginEffectDescriptors, PluginSoundDescriptors } from "@/Application/Ports/Interfaces/PluginSoundMeasure";
import type { SqlRow } from "@/Application/Ports/Types/SqlRow";

import { PersistenceErrorMapper } from "../Errors/PersistenceErrorMapper";
import type { RepositoryContext } from "../Interfaces/RepositoryContext";

export class PluginIndexRepository
{
  private readonly context: RepositoryContext;

  constructor(context: RepositoryContext)
  {
    this.context = context;
  }

  async load(): Promise<{ readonly plugins: IndexedPlugin[]; readonly presets: IndexedPreset[] }>
  {
    const { port, assertUsable } = this.context;

    assertUsable();

    try {
      const plugins = await port.select(`SELECT * FROM plugin_index_plugins ORDER BY id`);
      const presets = await port.select(`SELECT * FROM plugin_index_presets ORDER BY id`);

      return { plugins: plugins.map((row) => PluginIndexRepository.plugin(row)), presets: presets.map((row) => PluginIndexRepository.preset(row)) };
    } catch (error) {
      throw PersistenceErrorMapper.toPersistenceError(error);
    }
  }

  async replace(plugins: readonly IndexedPlugin[], presets: readonly IndexedPreset[]): Promise<void>
  {
    const { port, assertWritable } = this.context;

    assertWritable();

    const steps = [
      { sql: `DELETE FROM plugin_index_presets`, params: [] },
      { sql: `DELETE FROM plugin_index_plugins`, params: [] },
      ...plugins.map((plugin) => ({
        sql:
          `INSERT INTO plugin_index_plugins (id, slug, name, vendor, version, format, kind, path, status, params_json, features_json, measuring, bridged) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        params: [
          plugin.id,
          plugin.slug,
          plugin.name,
          plugin.vendor,
          plugin.version,
          plugin.format,
          plugin.kind,
          plugin.path,
          plugin.status,
          JSON.stringify(plugin.params),
          JSON.stringify(plugin.features),
          plugin.measuring ? 1 : 0,
          plugin.bridged ? 1 : 0,
        ],
      })),
      ...presets.map((preset) => ({
        sql:
          `INSERT INTO plugin_index_presets (id, plugin_id, name, location, load_key, category, tags, creator, description, role, descriptors_json, failure_json, file_stamp, effect_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        params: [
          preset.id,
          preset.pluginId,
          preset.name,
          preset.location,
          preset.loadKey,
          preset.category,
          JSON.stringify(preset.tags),
          preset.creator,
          preset.description,
          preset.role,
          preset.descriptors === null ? null : JSON.stringify(preset.descriptors),
          preset.failure === undefined ? null : JSON.stringify(preset.failure),
          preset.fileStamp,
          preset.effect === undefined ? null : JSON.stringify(preset.effect),
        ],
      })),
    ];

    try {
      await port.runTransaction(steps);
    } catch (error) {
      throw PersistenceErrorMapper.toPersistenceError(error);
    }
  }

  async saveDescriptors(presetId: string, descriptors: PluginSoundDescriptors, measuredAs?: PresetFile): Promise<void>
  {
    await this.updatePreset("descriptors_json", JSON.stringify(descriptors), presetId, measuredAs);
  }

  async saveEffect(presetId: string, effect: PluginEffectDescriptors, measuredAs?: PresetFile): Promise<void>
  {
    await this.updatePreset("effect_json", JSON.stringify(effect), presetId, measuredAs);
  }

  async saveFailure(presetId: string, failure: PresetMeasureFailure | null, measuredAs?: PresetFile): Promise<void>
  {
    await this.updatePreset("failure_json", failure === null ? null : JSON.stringify(failure), presetId, measuredAs);
  }

  async forgetMeasurement(presetId: string): Promise<void>
  {
    await this.updatePreset("descriptors_json", null, presetId, undefined);
    await this.updatePreset("effect_json", null, presetId, undefined);
  }

  private async updatePreset(column: "descriptors_json" | "effect_json" | "failure_json", value: string | null, presetId: string, measuredAs: PresetFile | undefined): Promise<void>
  {
    const { port, assertWritable } = this.context;
    const sameFile = measuredAs === undefined ? "" : " AND plugin_id = ? AND location IS ? AND load_key IS ? AND file_stamp IS ?";
    const fileParams = measuredAs === undefined ? [] : [measuredAs.pluginId, measuredAs.location, measuredAs.loadKey, measuredAs.fileStamp];

    assertWritable();

    try {
      await port.execute(`UPDATE plugin_index_presets SET ${column} = ? WHERE id = ?${sameFile}`, [value, presetId, ...fileParams]);
    } catch (error) {
      throw PersistenceErrorMapper.toPersistenceError(error);
    }
  }

  private static plugin(row: SqlRow): IndexedPlugin
  {
    return {
      id: String(row["id"]),
      slug: String(row["slug"]),
      name: String(row["name"]),
      vendor: String(row["vendor"]),
      version: String(row["version"]),
      format: row["format"] === "vst3" ? "vst3" : "clap",
      kind: String(row["kind"]) as IndexedPlugin["kind"],
      path: String(row["path"]),
      status: String(row["status"]),
      params: JSON.parse(String(row["params_json"])) as IndexedPlugin["params"],
      features: JSON.parse(String(row["features_json"])) as IndexedPlugin["features"],
      measuring: Number(row["measuring"]) === 1,
      bridged: Number(row["bridged"]) === 1,
    };
  }

  private static preset(row: SqlRow): IndexedPreset
  {
    const text = (value: unknown): string | null => (typeof value === "string" ? value : null);
    const descriptors = text(row["descriptors_json"]);
    const failure = text(row["failure_json"]);
    const effect = text(row["effect_json"]);

    return {
      id: String(row["id"]),
      pluginId: String(row["plugin_id"]),
      name: String(row["name"]),
      location: text(row["location"]),
      loadKey: text(row["load_key"]),
      fileStamp: text(row["file_stamp"]),
      category: text(row["category"]),
      tags: JSON.parse(String(row["tags"])) as string[],
      creator: text(row["creator"]),
      description: text(row["description"]),
      role: text(row["role"]),
      descriptors: descriptors === null ? null : JSON.parse(descriptors) as IndexedPreset["descriptors"],
      ...(effect === null ? {} : { effect: JSON.parse(effect) as PluginEffectDescriptors }),
      ...(failure === null ? {} : { failure: JSON.parse(failure) as PresetMeasureFailure }),
    };
  }
}
