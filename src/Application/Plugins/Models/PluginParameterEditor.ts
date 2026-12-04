import type { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import { ScoreParseMemo } from "@/Application/Songs/Models/ScoreParseMemo";
import { SCORE_PLUGIN_SOUND_REFERENCE } from "@/Domain/Music/Score/Config/ScorePatterns";
import type { ProjectFile } from "@/Domain/Project/Interfaces/ProjectFile";
import type { ProjectPluginSound } from "@/Domain/Project/Types/ProjectPluginSound";
import type { ScoreCommand } from "@/Domain/Transactions/Types/ScoreCommand";

import type { PluginSlotPlace } from "../Interfaces/PluginSlotPlace";
import type { PluginSoundDetails } from "../Interfaces/PluginSoundDetails";
import type { PluginSoundInspector } from "./PluginSoundInspector";
import { PluginSoundSharing } from "./PluginSoundSharing";

export class PluginParameterEditor
{
  static readonly MAX_PARAMS = 4_096;
  private readonly inspector: PluginSoundInspector;
  private readonly projectFiles: ProjectFileService;

  constructor(inspector: PluginSoundInspector, projectFiles: ProjectFileService)
  {
    this.inspector = inspector;
    this.projectFiles = projectFiles;
  }

  details(reference: string): Promise<PluginSoundDetails>
  {
    return this.inspector.details(reference, this.projectFiles.current(), { limit: PluginParameterEditor.MAX_PARAMS });
  }

  revision(reference: string): string
  {
    const match = SCORE_PLUGIN_SOUND_REFERENCE.exec(reference);
    const sound = match === null ? undefined : this.projectFiles.current()?.pluginSounds.find((entry) => entry.slug === match[1] && entry.name === match[2]);

    return sound === undefined ? "" : JSON.stringify(sound);
  }

  pluginOf(reference: string): { readonly id: string; readonly name: string } | null
  {
    const match = SCORE_PLUGIN_SOUND_REFERENCE.exec(reference);
    const project = this.projectFiles.current();
    const sound = match === null ? undefined : project?.pluginSounds.find((entry) => entry.slug === match[1] && entry.name === match[2]);

    if (sound === undefined) {
      return null;
    }

    return { id: sound.pluginId, name: project?.plugins.find((lock) => lock.id === sound.pluginId)?.name ?? sound.pluginId };
  }

  subscribe(listener: () => void): () => void
  {
    return this.projectFiles.subscribe(listener);
  }

  setParam(reference: string, id: number, value: number, place: PluginSlotPlace | null = null): void
  {
    const match = SCORE_PLUGIN_SOUND_REFERENCE.exec(reference);
    const project = this.projectFiles.get();
    const sound = match === null ? undefined : project.pluginSounds.find((entry) => entry.slug === match[1] && entry.name === match[2]);

    if (sound === undefined) {
      throw new Error(`\`${reference}\` is not a plugin sound of this project.`);
    }

    if (sound.params[String(id)] === value) {
      return;
    }

    const commands = place === null ? [] : this.ownSlot(project, reference, sound, place);
    const target = commands.length === 0 ? sound : PluginSoundSharing.copy(project, sound);
    const edited = { ...target, params: { ...target.params, [String(id)]: value } };

    if (commands.length === 0) {
      const pluginSounds = project.pluginSounds.map((entry) => (entry === sound ? edited : entry));

      this.projectFiles.update({ ...project, pluginSounds }, `plugin parameter ${sound.slug}/${sound.name}`, "plugin-sound");

      return;
    }

    const retarget = commands.map((command) => (command.kind === "setEffects" ? PluginParameterEditor.retarget(command, place, edited) : command));
    const outcome = this.projectFiles.applyScoreTransaction(retarget, { projectEdit: (current) => ({ ...current, pluginSounds: [...current.pluginSounds, edited] }) });

    if (!outcome.ok) {
      throw new Error(outcome.error);
    }
  }

  private ownSlot(project: ProjectFile, reference: string, sound: ProjectPluginSound, place: PluginSlotPlace): ScoreCommand[]
  {
    const song = this.projectFiles.activeSong();
    const score = ScoreParseMemo.parse(song.score);
    const chain = score.effects.find((entry) => entry.target === place.chain);
    const slot = chain?.slots[place.slot];

    if (chain === undefined || slot?.kind !== "plugin" || `plugin/${slot.arg ?? ""}` !== reference) {
      return [];
    }

    const shared = PluginSoundSharing.places(project, { id: song.id, score }, `plugin/${sound.slug}/${sound.name}`) > 1;

    return shared ? [{ kind: "setEffects", target: chain.target, slots: chain.slots }] : [];
  }

  private static retarget(command: Extract<ScoreCommand, { kind: "setEffects" }>, place: PluginSlotPlace | null, sound: ProjectPluginSound): ScoreCommand
  {
    const slots = command.slots.map((slot, at) => (at === place?.slot ? { ...slot, arg: `${sound.slug}/${sound.name}` } : slot));

    return { ...command, slots };
  }
}
