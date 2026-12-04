import type { PluginIndex } from "@/Application/Plugins/Models/PluginIndex";
import { PluginLibraryAssigner } from "@/Application/Plugins/Models/PluginLibraryAssigner";
import { PluginPresetAssigner } from "@/Application/Plugins/Models/PluginPresetAssigner";
import type { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import { ProjectStampGuard } from "@/Application/Projects/ProjectFiles/Models/ProjectStampGuard";
import { SCORE_PLUGIN_SOUND_REFERENCE } from "@/Domain/Music/Score/Config/ScorePatterns";
import type { Score } from "@/Domain/Music/Score/Types/ScoreAst";
import type { ProjectFile } from "@/Domain/Project/Interfaces/ProjectFile";
import type { ProjectPluginSound } from "@/Domain/Project/Types/ProjectPluginSound";
import { ScoreCommandApplier } from "@/Domain/Transactions/Models/ScoreCommandApplier";
import type { ScoreCommand } from "@/Domain/Transactions/Types/ScoreCommand";

import type { PluginSoundBatch } from "../Interfaces/PluginSoundBatch";
import type { PluginSoundRequest } from "../Interfaces/PluginSoundRequest";
import type { PluginTunedSound } from "../Interfaces/PluginTunedSound";
import type { PluginSoundTuner } from "./PluginSoundTuner";

export class PluginSoundAssignments
{
  private readonly index: PluginIndex;
  private readonly assigner: PluginPresetAssigner;
  private readonly library: PluginLibraryAssigner;
  private readonly tuner: PluginSoundTuner;
  private readonly projectFiles: ProjectFileService;

  constructor(
    services: { readonly index: PluginIndex; readonly assigner: PluginPresetAssigner; readonly library: PluginLibraryAssigner; readonly tuner: PluginSoundTuner },
    projectFiles: ProjectFileService,
  )
  {
    this.index = services.index;
    this.assigner = services.assigner;
    this.library = services.library;
    this.tuner = services.tuner;
    this.projectFiles = projectFiles;
  }

  static requests(score: Score, project: ProjectFile, entries: ReadonlyArray<Record<string, unknown>>, knows: (reference: string) => boolean): PluginSoundRequest[] | { readonly error: string }
  {
    const requested: PluginSoundRequest[] = [];

    for (const entry of entries) {
      const track = String(entry["track"]);
      const preset = typeof entry["preset"] === "string" ? entry["preset"] : "";
      const params = PluginSoundAssignments.params(entry);

      if ((preset.startsWith("plugin/") || PluginLibraryAssigner.isReference(preset)) && knows(preset)) {
        requested.push({ track, preset, params });
      } else if (params !== null && preset === "") {
        const playing = PluginSoundAssignments.playing(score, track);

        if (playing === null || PluginSoundAssignments.projectSound(playing, project) === undefined) {
          return { error: `sounds: \`params\` set a plugin sound's parameters; ${track} plays ${playing === null ? "nothing yet" : `\`${playing}\``}. Give it a plugin preset in the same item.` };
        }

        requested.push({ track, preset: null, params });
      }
    }

    return requested;
  }

  async assign(score: Score, project: ProjectFile, entries: readonly PluginSoundRequest[]): Promise<PluginSoundBatch>
  {
    const stamp = ProjectStampGuard.stamp(this.projectFiles);
    const commands: ScoreCommand[] = [];
    const sounds: ProjectPluginSound[] = [];
    const assigned: PluginSoundBatch["assigned"][number][] = [];
    const tuned: PluginTunedSound[] = [];
    const now = (): ProjectFile => ({ ...project, pluginSounds: PluginSoundAssignments.upsert(project.pluginSounds, sounds) });
    let current = score;

    for (const { track, preset, params } of entries) {
      const prepared = preset === null ? [] : await this.prepare(current, now(), { track, preset }, { sounds, assigned });

      current = PluginSoundAssignments.applied(current, prepared);
      commands.push(...prepared);

      const sound = params === null ? undefined : PluginSoundAssignments.projectSound(PluginSoundAssignments.playing(current, track) ?? "", now());

      if (params !== null && sound !== undefined) {
        const done = await this.tuner.tune(current, now(), { track, sound, params });

        if (done.sound !== null) {
          sounds.splice(0, sounds.length, ...PluginSoundAssignments.upsert(sounds, [done.sound]));
        }

        current = PluginSoundAssignments.applied(current, done.commands);
        commands.push(...done.commands);
        tuned.push(done.report);
      }
    }

    const projectEdit = (edited: ProjectFile): ProjectFile => ({ ...edited, pluginSounds: PluginSoundAssignments.upsert(edited.pluginSounds, sounds) });

    return { commands, projectEdit, stamp, assigned, tuned };
  }

  static projectSound(reference: string, project: ProjectFile | null): ProjectPluginSound | undefined
  {
    const match = SCORE_PLUGIN_SOUND_REFERENCE.exec(reference);

    return match === null ? undefined : project?.pluginSounds.find((sound) => sound.slug === match[1] && sound.name === match[2]);
  }

  private async prepare(
    current: Score,
    project: ProjectFile,
    entry: { readonly track: string; readonly preset: string },
    batch: { readonly sounds: ProjectPluginSound[]; readonly assigned: PluginSoundBatch["assigned"][number][] },
  ): Promise<readonly ScoreCommand[]>
  {
    const { track, preset } = entry;
    const existing = PluginSoundAssignments.projectSound(preset, project);

    if (existing === undefined && PluginLibraryAssigner.isReference(preset)) {
      const copied = await this.library.prepare(current, project, track, preset);

      batch.sounds.push(copied.sound);
      batch.assigned.push({ track, sound: `plugin/${copied.sound.slug}/${copied.sound.name}`, macros: copied.macros, limited: copied.sound.stateSha256 === null });

      return copied.commands;
    }

    if (existing === undefined) {
      const assignment = await this.assigner.prepare(current, project, track, preset);

      batch.sounds.push(assignment.sound);
      batch.assigned.push({ track, sound: `plugin/${assignment.sound.slug}/${assignment.sound.name}`, macros: assignment.macros.map((macro) => macro.name), limited: assignment.limited });

      return assignment.commands;
    }

    const effect = this.index.plugin(existing.pluginId)?.kind === "effect";

    batch.assigned.push({ track, sound: preset, macros: [], limited: existing.stateSha256 === null });

    const declared = current.plugins.some((entry) => entry.slug === existing.slug);
    const declaration: ScoreCommand[] = declared ? [] : [{ kind: "setPlugin", slug: existing.slug, id: existing.pluginId }];

    return [...declaration, ...PluginPresetAssigner.retarget(current, track, preset, effect)];
  }

  private static playing(score: Score, track: string): string | null
  {
    return [...score.tracks, ...score.layers].find((item) => item.name === track)?.sound ?? null;
  }

  private static params(entry: Record<string, unknown>): Readonly<Record<string, unknown>> | null
  {
    const params: unknown = entry["params"];

    return typeof params === "object" && params !== null && !Array.isArray(params) && Object.keys(params).length > 0 ? params as Record<string, unknown> : null;
  }

  private static upsert(sounds: readonly ProjectPluginSound[], added: readonly ProjectPluginSound[]): ProjectPluginSound[]
  {
    const unique = added.filter((sound, index) => !added.slice(index + 1).some((later) => later.slug === sound.slug && later.name === sound.name));

    return [...sounds.filter((entry) => !unique.some((sound) => sound.slug === entry.slug && sound.name === entry.name)), ...unique];
  }

  private static applied(score: Score, commands: readonly ScoreCommand[]): Score
  {
    let next = score;

    for (const command of commands) {
      const result = ScoreCommandApplier.apply(next, command);

      if (result.error !== undefined) {
        throw new Error(result.error);
      }

      next = result.score;
    }

    return next;
  }
}
