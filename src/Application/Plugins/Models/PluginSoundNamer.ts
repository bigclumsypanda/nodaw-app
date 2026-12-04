import { PluginTrackResolver } from "@/Application/Audio/Models/PluginTrackResolver";
import type { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import { SCORE_CHAIN_PARAM_TARGET, SCORE_PLUGIN_PARAM_TARGET, SCORE_PLUGIN_SOUND_PATTERN, SCORE_PLUGIN_SOUND_REFERENCE } from "@/Domain/Music/Score/Config/ScorePatterns";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import { PROJECT_LIMITS } from "@/Domain/Project/Config/ProjectLimits";
import type { ProjectFile } from "@/Domain/Project/Interfaces/ProjectFile";
import type { ProjectPluginSound } from "@/Domain/Project/Types/ProjectPluginSound";
import type { ScoreTransactionOutcome } from "@/Domain/Transactions/Types/ScoreCommand";

import type { PluginSoundNaming } from "../Interfaces/PluginSoundNaming";

export class PluginSoundNamer
{
  private readonly files: ProjectFileService;

  constructor(files: ProjectFileService)
  {
    this.files = files;
  }

  save(request: PluginSoundNaming): ScoreTransactionOutcome
  {
    const project = this.files.get();
    const match = SCORE_PLUGIN_SOUND_REFERENCE.exec(request.sound);
    const sound = project.pluginSounds.find((entry) => match !== null && entry.slug === match[1] && entry.name === match[2]);
    const description = request.description.replace(/\s+/gu, " ").trim();
    const problem = PluginSoundNamer.problem(project, sound, request.name, description);

    if (sound === undefined || problem !== null) {
      return { ok: false, error: problem ?? `The project has no plugin sound \`${request.sound}\`.` };
    }

    const score = this.files.activeSong().score;
    const macros = ScoreParser.parse({ text: score }).macros.filter((macro) => macro.track === request.track);
    const params = PluginTrackResolver.params(sound, macros, request.target === "chain" ? SCORE_CHAIN_PARAM_TARGET : SCORE_PLUGIN_PARAM_TARGET);
    const named: ProjectPluginSound = { ...sound, name: request.name, description, params };
    const edit = (current: ProjectFile): ProjectFile => ({ ...current, pluginSounds: PluginSoundNamer.upsert(current.pluginSounds, named) });

    if (named.name === sound.name) {
      this.files.update(edit(project), `describe plugin sound ${sound.slug}/${sound.name}`, "plugin-sound");

      return { ok: true, changed: [`plugin-sound:${sound.slug}/${sound.name}`], text: score, revision: this.files.scores.revision, inactiveMacros: [] };
    }

    const reference = `plugin/${sound.slug}/${named.name}`;
    const command = request.target === "chain" ? { kind: "setTrack" as const, track: request.track, chain: reference } : { kind: "setTrack" as const, track: request.track, sound: reference };

    return this.files.applyScoreTransaction([command], { projectEdit: edit });
  }

  private static problem(project: ProjectFile, sound: ProjectPluginSound | undefined, name: string, description: string): string | null
  {
    if (!SCORE_PLUGIN_SOUND_PATTERN.test(name)) {
      return "A sound name is lowercase letters, digits and dashes, such as `warm-strings`.";
    }

    if (description.length > PROJECT_LIMITS.maxPluginSoundDescriptionLength) {
      return `A description has at most ${PROJECT_LIMITS.maxPluginSoundDescriptionLength} characters.`;
    }

    const taken = sound !== undefined && name !== sound.name && project.pluginSounds.some((entry) => entry.slug === sound.slug && entry.name === name);

    return taken ? `The project already has a sound \`plugin/${sound.slug}/${name}\`.` : null;
  }

  private static upsert(sounds: readonly ProjectPluginSound[], sound: ProjectPluginSound): ProjectPluginSound[]
  {
    return [...sounds.filter((entry) => entry.slug !== sound.slug || entry.name !== sound.name), sound].sort((left, right) => `${left.slug}/${left.name}`.localeCompare(`${right.slug}/${right.name}`));
  }
}
