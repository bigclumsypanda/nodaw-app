import { DocumentStoreError } from "@/Application/Errors/DocumentStoreError";
import { PLUGIN_ID_PATTERN, SCORE_PLUGIN_SLUG_PATTERN, SCORE_PLUGIN_SOUND_PATTERN } from "@/Domain/Music/Score/Config/ScorePatterns";
import { PluginArticulationMapCodec } from "@/Domain/Plugins/Models/PluginArticulationMapCodec";
import { PROJECT_LIMITS } from "@/Domain/Project/Config/ProjectLimits";
import { PlayableKeyRange } from "@/Domain/Project/Models/PlayableKeyRange";
import { PluginExpressionControlRules } from "@/Domain/Project/Models/PluginExpressionControlRules";
import type { ProjectPluginPresetOrigin, ProjectPluginSound } from "@/Domain/Project/Types/ProjectPluginSound";

import type { ProjectTextAssetRequest } from "../Types/ProjectAssetsRequest";
import { CanonicalJson } from "./CanonicalJson";
import { ProjectFieldReader } from "./ProjectFieldReader";

// The file is untrusted: every field is bounded and unknown fields are refused.
export class PluginSoundCodec
{
  private static readonly FIELDS = ["pluginId", "pluginVersion", "origin", "params", "stateSha256", "description", "articulations", "playableRange", "expression"] as const;
  private static readonly SHA256 = /^[0-9a-f]{64}$/u;
  private static readonly ENTRY = /^([a-z][a-z0-9-]{0,31})\/([a-z0-9][a-z0-9-]{0,63})\.json$/u;

  static encode(sound: ProjectPluginSound): ProjectTextAssetRequest
  {
    return {
      name: `${sound.slug}/${sound.name}.json`,
      text: CanonicalJson.stringify({
        pluginId: sound.pluginId,
        pluginVersion: sound.pluginVersion,
        origin: sound.origin,
        params: sound.params,
        stateSha256: sound.stateSha256,
        description: sound.description,
        ...(sound.articulations === null ? {} : { articulations: sound.articulations }),
        ...(sound.playableRange === undefined ? {} : { playableRange: sound.playableRange }),
        ...(sound.expression === undefined ? {} : { expression: sound.expression }),
      }),
    };
  }

  static decode(entry: ProjectTextAssetRequest): ProjectPluginSound
  {
    const match = PluginSoundCodec.ENTRY.exec(entry.name);

    if (match === null || !SCORE_PLUGIN_SLUG_PATTERN.test(match[1] ?? "") || !SCORE_PLUGIN_SOUND_PATTERN.test(match[2] ?? "")) {
      throw new DocumentStoreError("schema_error", `plugin sound entry '${entry.name}' must be plugins/<alias>/<name>.json`);
    }

    let fields: Record<string, unknown>;

    try {
      fields = ProjectFieldReader.object(JSON.parse(entry.text) as unknown, PluginSoundCodec.FIELDS);
    } catch (error) {
      throw new DocumentStoreError("schema_error", `plugin sound '${entry.name}': ${error instanceof Error ? error.message : "invalid JSON"}`);
    }

    const pluginId = ProjectFieldReader.text(fields["pluginId"], 128);
    const state = fields["stateSha256"];

    if (!PLUGIN_ID_PATTERN.test(pluginId) || (state !== null && (typeof state !== "string" || !PluginSoundCodec.SHA256.test(state)))) {
      throw new DocumentStoreError("schema_error", `plugin sound '${entry.name}' has an invalid plugin id or state hash`);
    }

    const range = fields["playableRange"] === undefined ? undefined : PlayableKeyRange.read(fields["playableRange"]);

    if (range === null) {
      throw new DocumentStoreError("schema_error", `plugin sound '${entry.name}' has an invalid playable range`);
    }

    const expression = fields["expression"] === undefined ? undefined : PluginExpressionControlRules.read(fields["expression"]);

    if (expression === null) {
      throw new DocumentStoreError("schema_error", `plugin sound '${entry.name}' has an invalid expression controller`);
    }

    return {
      slug: match[1]!,
      name: match[2]!,
      pluginId,
      pluginVersion: ProjectFieldReader.text(fields["pluginVersion"], PROJECT_LIMITS.maxPluginTextLength),
      origin: PluginSoundCodec.origin(fields["origin"]),
      params: PluginSoundCodec.params(fields["params"]),
      stateSha256: state,
      description: fields["description"] === undefined ? "" : PluginSoundCodec.description(fields["description"]),
      articulations: PluginSoundCodec.articulations(entry.name, fields["articulations"]),
      ...(range === undefined ? {} : { playableRange: range }),
      ...(expression === undefined ? {} : { expression }),
    };
  }

  private static articulations(name: string, value: unknown): ProjectPluginSound["articulations"]
  {
    if (value === undefined || value === null) {
      return null;
    }

    try {
      return PluginArticulationMapCodec.decode(value);
    } catch (error) {
      throw new DocumentStoreError("schema_error", `plugin sound '${name}': ${error instanceof Error ? error.message : "invalid articulations"}`);
    }
  }

  private static description(value: unknown): string
  {
    const text = typeof value === "string" ? value : null;

    if (text === null || text.length > PROJECT_LIMITS.maxPluginSoundDescriptionLength || /\p{Cc}/u.test(text)) {
      throw new DocumentStoreError("schema_error", "a plugin sound description is one line of text");
    }

    return text;
  }

  private static origin(value: unknown): ProjectPluginPresetOrigin | null
  {
    if (value === null) {
      return null;
    }

    const origin = ProjectFieldReader.object(value, ["file", "key"]);
    const file = origin["file"] === null ? null : ProjectFieldReader.text(origin["file"], PROJECT_LIMITS.maxPresetPathLength);
    const key = origin["key"] === null ? null : ProjectFieldReader.text(origin["key"], PROJECT_LIMITS.maxPresetPathLength);

    if (file === null && key === null) {
      throw new DocumentStoreError("schema_error", "a plugin sound origin names a preset file or key");
    }

    return { file, key };
  }

  private static params(value: unknown): Record<string, number>
  {
    const params = ProjectFieldReader.object(value);
    const entries = Object.entries(params);

    if (entries.length > PROJECT_LIMITS.maxPluginParams) {
      throw new DocumentStoreError("schema_error", `a plugin sound holds at most ${PROJECT_LIMITS.maxPluginParams} parameters`);
    }

    for (const [id, number] of entries) {
      if (!/^\d{1,10}$/u.test(id) || Number(id) > 0xffff_ffff || typeof number !== "number" || !Number.isFinite(number)) {
        throw new DocumentStoreError("schema_error", "plugin parameters are numeric ids with finite values");
      }
    }

    return params as Record<string, number>;
  }
}
