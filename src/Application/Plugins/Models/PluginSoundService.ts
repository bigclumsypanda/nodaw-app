import type { CapturedPluginSound } from "@/Application/Ports/Interfaces/CapturedPluginSound";
import type { PluginHostPort } from "@/Application/Ports/Interfaces/PluginHostPort";
import type { ProjectStamp } from "@/Application/Projects/ProjectFiles/Interfaces/ProjectStamp";
import type { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import { ProjectStampGuard } from "@/Application/Projects/ProjectFiles/Models/ProjectStampGuard";
import type { ProjectFile } from "@/Domain/Project/Interfaces/ProjectFile";
import type { ProjectPluginSound } from "@/Domain/Project/Types/ProjectPluginSound";
import type { ScoreCommand, ScoreTransactionOutcome } from "@/Domain/Transactions/Types/ScoreCommand";
import { Base64Bytes } from "@/Shared/Lib/Models/Base64Bytes";

import type { CapturedSoundResult } from "../Interfaces/CapturedSoundResult";
import type { PluginSoundDraft } from "../Interfaces/PluginSoundDraft";
import type { PluginCatalog } from "./PluginCatalog";

export class PluginSoundService
{
  private readonly port: Pick<PluginHostPort, "capturePluginSound">;
  private readonly projectFiles: ProjectFileService;
  private readonly catalog: PluginCatalog;

  constructor(port: Pick<PluginHostPort, "capturePluginSound">, projectFiles: ProjectFileService, catalog: PluginCatalog)
  {
    this.port = port;
    this.projectFiles = projectFiles;
    this.catalog = catalog;
  }

  async create(draft: PluginSoundDraft): Promise<CapturedSoundResult>
  {
    const stamp = ProjectStampGuard.stamp(this.projectFiles);
    const installed = this.installed(draft.pluginId);
    const { texts = {}, ...rest } = draft;
    const captured = await this.port.capturePluginSound({ pluginId: draft.pluginId, file: installed.file, origin: draft.origin, params: draft.params, texts });

    await this.store(captured, stamp);

    const sound = {
      ...rest,
      pluginVersion: installed.version,
      params: PluginSoundService.kept(captured, PluginSoundService.withRead(captured, draft.params, texts)),
      stateSha256: captured.stateSha256,
      description: "",
      articulations: draft.articulations ?? null,
    };

    return { sound, ...PluginSoundService.details(captured), stamp };
  }

  async change(sound: ProjectPluginSound, params: Readonly<Record<string, number>>, texts: Readonly<Record<string, string>> = {}): Promise<CapturedSoundResult>
  {
    const stamp = ProjectStampGuard.stamp(this.projectFiles);
    const installed = this.installed(sound.pluginId);
    const merged = { ...sound.params, ...params };

    const captured = await this.port.capturePluginSound({
      pluginId: sound.pluginId,
      file: installed.file,
      stateRef: sound.stateSha256,
      origin: sound.stateSha256 === null ? sound.origin : null,
      params: merged,
      texts,
    });

    await this.store(captured, stamp);

    const kept = PluginSoundService.kept(captured, PluginSoundService.withRead(captured, merged, texts));
    const changed = { ...sound, pluginVersion: installed.version, params: kept, stateSha256: captured.stateSha256 };

    return { sound: changed, ...PluginSoundService.details(captured), stamp };
  }

  commit(captured: CapturedSoundResult, commands: readonly ScoreCommand[] = []): ScoreTransactionOutcome
  {
    ProjectStampGuard.assertCurrent(this.projectFiles, captured.stamp, "the plugin sound capture");

    const sound = captured.sound;
    const edit = (project: ProjectFile): ProjectFile => ({ ...project, pluginSounds: PluginSoundService.upsert(project.pluginSounds, sound) });

    if (commands.length > 0) {
      return this.projectFiles.applyScoreTransaction(commands, { projectEdit: edit });
    }

    const project = this.projectFiles.get();

    this.projectFiles.update(edit(project), `plugin sound ${sound.slug}/${sound.name}`, "plugin-sound");

    return { ok: true, changed: [`plugin-sound:${sound.slug}/${sound.name}`], text: this.projectFiles.activeSong().score, revision: this.projectFiles.scores.revision, inactiveMacros: [] };
  }

  private installed(pluginId: string): { readonly file: string; readonly version: string }
  {
    const installed = this.catalog.installed().get(pluginId);

    if (installed === undefined) {
      throw new Error(`Plugin ${pluginId} is not installed.`);
    }

    return installed;
  }

  private static kept(captured: CapturedPluginSound, overrides: Readonly<Record<string, number>>): Readonly<Record<string, number>>
  {
    if (captured.stateSha256 !== null) {
      return overrides;
    }

    return Object.fromEntries(captured.params.map((param) => [String(param.id), param.value]));
  }

  private static withRead(captured: CapturedPluginSound, overrides: Readonly<Record<string, number>>, texts: Readonly<Record<string, string>>): Readonly<Record<string, number>>
  {
    const unread = new Set(captured.unread ?? []);
    const read = captured.params.filter((param) => texts[String(param.id)] !== undefined && !unread.has(param.id));

    return { ...overrides, ...Object.fromEntries(read.map((param) => [String(param.id), param.value])) };
  }

  private static details(captured: CapturedPluginSound): Omit<CapturedSoundResult, "sound" | "stamp">
  {
    return {
      limited: captured.stateSha256 === null,
      infos: captured.infos,
      values: new Map(captured.params.map((param) => [param.id, param.value])),
      pages: captured.pages ?? [],
      unread: captured.unread ?? [],
    };
  }

  private async store(captured: CapturedPluginSound, stamp: ProjectStamp): Promise<void>
  {
    ProjectStampGuard.assertCurrent(this.projectFiles, stamp, "the plugin sound capture");

    if (captured.stateSha256 !== null && captured.stateBase64 !== null) {
      await this.projectFiles.assets.pluginStates.add(captured.stateSha256, Base64Bytes.decode(captured.stateBase64));
    }
  }

  private static upsert(sounds: readonly ProjectPluginSound[], sound: ProjectPluginSound): ProjectPluginSound[]
  {
    return [...sounds.filter((entry) => entry.slug !== sound.slug || entry.name !== sound.name), sound].sort((left, right) => `${left.slug}/${left.name}`.localeCompare(`${right.slug}/${right.name}`));
  }
}
