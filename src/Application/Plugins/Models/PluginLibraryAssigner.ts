import type { PluginHostPort } from "@/Application/Ports/Interfaces/PluginHostPort";
import type { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import { ProjectStampGuard } from "@/Application/Projects/ProjectFiles/Models/ProjectStampGuard";
import type { Score } from "@/Domain/Music/Score/Types/ScoreAst";
import type { ProjectFile } from "@/Domain/Project/Interfaces/ProjectFile";
import type { ProjectPluginSound } from "@/Domain/Project/Types/ProjectPluginSound";
import type { ScoreCommand } from "@/Domain/Transactions/Types/ScoreCommand";
import { Base64Bytes } from "@/Shared/Lib/Models/Base64Bytes";

import type { PluginCatalog } from "./PluginCatalog";
import type { PluginIndex } from "./PluginIndex";
import { PluginPresetAssigner } from "./PluginPresetAssigner";
import type { PluginSoundLibrary } from "./PluginSoundLibrary";

export class PluginLibraryAssigner
{
  static readonly PREFIX = "plugin-library/";

  private readonly library: PluginSoundLibrary;
  private readonly index: PluginIndex;
  private readonly catalog: PluginCatalog;
  private readonly host: Pick<PluginHostPort, "loadLibraryState">;
  private readonly projectFiles: ProjectFileService;

  constructor(
    services: { readonly library: PluginSoundLibrary; readonly index: PluginIndex; readonly catalog: PluginCatalog; readonly host: Pick<PluginHostPort, "loadLibraryState"> },
    projectFiles: ProjectFileService,
  )
  {
    this.library = services.library;
    this.index = services.index;
    this.catalog = services.catalog;
    this.host = services.host;
    this.projectFiles = projectFiles;
  }

  static isReference(reference: string): boolean
  {
    return reference.startsWith(PluginLibraryAssigner.PREFIX);
  }

  async prepare(
    score: Score,
    project: ProjectFile,
    track: string,
    reference: string,
  ): Promise<{ readonly commands: readonly ScoreCommand[]; readonly sound: ProjectPluginSound; readonly macros: readonly string[]; readonly effect: boolean }>
  {
    const copied = await this.copy(score, project, reference);
    const { entry, sound } = copied;
    const effect = copied.kind === "effect";
    const reserved = PluginPresetAssigner.reserved(score, track, effect);
    const macros = entry.macros.filter((macro) => !reserved.has(macro.name));
    const target = effect ? "chain" : "sound";

    const commands: ScoreCommand[] = [
      ...copied.commands,
      ...PluginPresetAssigner.retarget(score, track, `plugin/${sound.slug}/${sound.name}`, effect),
      ...macros.map((macro) => ({ kind: "setMacro" as const, track, name: macro.name, target: `${target}.param:${macro.param}`, range: macro.range, curve: null, defaultValue: macro.defaultValue })),
    ];

    return { commands, sound, macros: macros.map((macro) => macro.name), effect };
  }

  async effect(score: Score, project: ProjectFile, reference: string): Promise<{ readonly commands: readonly ScoreCommand[]; readonly sound: ProjectPluginSound }>
  {
    const copied = await this.copy(score, project, reference);

    if (copied.kind !== "effect") {
      throw new Error(`\`${reference}\` is an instrument sound of ${copied.entry.pluginName}; a chain slot takes an effect.`);
    }

    return { commands: copied.commands, sound: copied.sound };
  }

  async sound(score: Score, project: ProjectFile, reference: string): Promise<{ readonly sound: ProjectPluginSound; readonly name: string; readonly pluginName: string; readonly kind: string }>
  {
    const copied = await this.copy(score, project, reference);

    return { sound: copied.sound, name: copied.entry.name, pluginName: copied.entry.pluginName, kind: copied.kind };
  }

  private async copy(score: Score, project: ProjectFile, reference: string)
  {
    const entry = this.library.get(reference.slice(PluginLibraryAssigner.PREFIX.length));
    const plugin = entry === undefined ? undefined : this.index.plugin(entry.pluginId);
    const installed = entry === undefined ? undefined : this.catalog.installed().get(entry.pluginId);

    if (entry === undefined) {
      throw new Error(`\`${reference}\` is not in the sound library; call find_sounds with source=plugin.`);
    }

    if (plugin === undefined || installed === undefined) {
      throw new Error(`${entry.pluginName} (${entry.pluginId}) is not installed or switched off, so the library sound \`${entry.name}\` cannot play.`);
    }

    const stamp = ProjectStampGuard.stamp(this.projectFiles);
    const base64 = entry.stateSha256 === null ? null : await this.host.loadLibraryState(entry.stateSha256);

    ProjectStampGuard.assertCurrent(this.projectFiles, stamp, "the library sound");

    if (entry.stateSha256 !== null && base64 !== null) {
      await this.projectFiles.assets.pluginStates.add(entry.stateSha256, Base64Bytes.decode(base64));
    }

    const declared = score.plugins.find((alias) => alias.id === plugin.id)?.slug;
    const alias = declared ?? PluginPresetAssigner.free(plugin.slug, new Set(score.plugins.map((existing) => existing.slug)));

    const copy = project.pluginSounds.find((sound) =>
      sound.slug === alias && sound.pluginId === entry.pluginId && sound.stateSha256 === entry.stateSha256
      && JSON.stringify([sound.params, sound.origin, sound.articulations]) === JSON.stringify([entry.params, entry.origin, entry.articulations])
    );

    const name = copy?.name ?? PluginPresetAssigner.free(entry.id, new Set(project.pluginSounds.filter((sound) => sound.slug === alias).map((sound) => sound.name)));

    const sound: ProjectPluginSound = {
      slug: alias,
      name,
      pluginId: entry.pluginId,
      pluginVersion: installed.version,
      origin: entry.origin,
      params: entry.params,
      stateSha256: entry.stateSha256,
      description: entry.description,
      articulations: entry.articulations,
      ...(entry.playableRange === undefined ? {} : { playableRange: entry.playableRange }),
    };

    const commands: ScoreCommand[] = declared === undefined ? [{ kind: "setPlugin", slug: alias, id: plugin.id }] : [];

    return { entry, sound, commands, kind: plugin.kind };
  }
}
