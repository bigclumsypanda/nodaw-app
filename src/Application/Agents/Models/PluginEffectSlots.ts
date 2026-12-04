import type { PluginControl } from "@/Application/Plugins/Interfaces/PluginControl";
import { PluginControls } from "@/Application/Plugins/Models/PluginControls";
import type { PluginIndex } from "@/Application/Plugins/Models/PluginIndex";
import { PluginLibraryAssigner } from "@/Application/Plugins/Models/PluginLibraryAssigner";
import { PluginParamTuning } from "@/Application/Plugins/Models/PluginParamTuning";
import { PluginPresetAssigner } from "@/Application/Plugins/Models/PluginPresetAssigner";
import type { PluginSoundService } from "@/Application/Plugins/Models/PluginSoundService";
import { PluginSoundSharing } from "@/Application/Plugins/Models/PluginSoundSharing";
import type { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import { ProjectStampGuard } from "@/Application/Projects/ProjectFiles/Models/ProjectStampGuard";
import type { Score } from "@/Domain/Music/Score/Types/ScoreAst";
import type { ProjectFile } from "@/Domain/Project/Interfaces/ProjectFile";
import type { ProjectPluginSound } from "@/Domain/Project/Types/ProjectPluginSound";
import type { ScoreCommand } from "@/Domain/Transactions/Types/ScoreCommand";

import type { PluginEffectBatch } from "../Interfaces/PluginEffectBatch";
import type { PluginSlotDone } from "../Interfaces/PluginSlotDone";
import type { PluginSlotReport } from "../Interfaces/PluginSlotReport";
import type { PluginSlotRequest } from "../Interfaces/PluginSlotRequest";
import { PluginTuningReport } from "./PluginTuningReport";

export class PluginEffectSlots
{
  private static readonly CONTROLS = 16;
  private readonly index: PluginIndex;
  private readonly sounds: PluginSoundService;
  private readonly assigner: PluginPresetAssigner;
  private readonly library: PluginLibraryAssigner;
  private readonly projectFiles: ProjectFileService;

  constructor(
    services: { readonly index: PluginIndex; readonly sounds: PluginSoundService; readonly assigner: PluginPresetAssigner; readonly library: PluginLibraryAssigner },
    projectFiles: ProjectFileService,
  )
  {
    this.index = services.index;
    this.sounds = services.sounds;
    this.assigner = services.assigner;
    this.library = services.library;
    this.projectFiles = projectFiles;
  }

  async prepare(score: Score, project: ProjectFile, requests: readonly PluginSlotRequest[]): Promise<PluginEffectBatch>
  {
    const stamp = ProjectStampGuard.stamp(this.projectFiles);
    const args = new Map<string, string>();
    const commands: ScoreCommand[] = [];
    const created: ProjectPluginSound[] = [];
    const reports: PluginSlotReport[] = [];
    const refused: string[] = [];
    let current = score;

    for (const request of requests) {
      const where = `${request.target} plugin effect`;

      try {
        const projectNow = { ...project, pluginSounds: PluginEffectSlots.upsert(project.pluginSounds, created) };
        const done = request.preset === null ? await this.retune(current, projectNow, request) : await this.capture(current, projectNow, request);

        if (done === null) {
          args.set(request.key, request.sound ?? "");
          continue;
        }

        args.set(request.key, `${done.sound.slug}/${done.sound.name}`);
        created.push(done.sound);
        commands.push(...done.commands);
        current = { ...current, plugins: [...current.plugins, ...done.commands.flatMap((command) => (command.kind === "setPlugin" ? [{ slug: command.slug, id: command.id, line: 0 }] : []))] };
        reports.push(this.report(request.target, done));
      } catch (error) {
        refused.push(`${where}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }

    const projectEdit = (edited: ProjectFile): ProjectFile => ({ ...edited, pluginSounds: PluginEffectSlots.upsert(edited.pluginSounds, created) });

    return { args, commands, projectEdit, stamp, reports, refused };
  }

  private async capture(score: Score, project: ProjectFile, request: PluginSlotRequest): Promise<PluginSlotDone>
  {
    if (PluginLibraryAssigner.isReference(request.preset ?? "")) {
      return this.fromLibrary(score, project, request);
    }

    const preset = this.index.preset(request.preset ?? "");
    const plugin = preset === undefined ? undefined : this.index.plugin(preset.pluginId);
    const tuning = PluginParamTuning.resolve(request.params, plugin?.params ?? []);
    const captured = await this.assigner.captureEffect(score, project, request.preset ?? "", tuning);
    const placed = PluginPresetAssigner.effectSlot(score, project, request.target, captured.sound);

    return { sound: placed.sound, commands: placed.commands.filter((command) => command.kind === "setPlugin"), captured, tuning, plugin: plugin?.name ?? captured.sound.pluginId };
  }

  private async fromLibrary(score: Score, project: ProjectFile, request: PluginSlotRequest): Promise<PluginSlotDone>
  {
    const copied = await this.library.effect(score, project, request.preset ?? "");
    const plugin = this.index.plugin(copied.sound.pluginId);
    const tuning = PluginParamTuning.resolve(request.params, plugin?.params ?? []);
    const tuned = Object.keys(request.params).length === 0 ? copied.sound : this.own(score, project, request.target, copied.sound);
    const captured = await this.sounds.change(tuned, tuning.params, tuning.texts);

    return { sound: captured.sound, commands: copied.commands, captured, tuning, plugin: plugin?.name ?? copied.sound.pluginId };
  }

  private async retune(score: Score, project: ProjectFile, request: PluginSlotRequest): Promise<PluginSlotDone | null>
  {
    if (Object.keys(request.params).length === 0) {
      return null;
    }

    const [slug, name] = (request.sound ?? "").split("/");
    const sound = project.pluginSounds.find((entry) => entry.slug === slug && entry.name === name);

    if (sound === undefined) {
      throw new Error(`\`${request.sound ?? ""}\` is not a plugin sound of this project; capture an effect preset with \`preset\`.`);
    }

    const plugin = this.index.plugin(sound.pluginId);
    const tuning = PluginParamTuning.resolve(request.params, plugin?.params ?? []);
    const captured = await this.sounds.change(this.own(score, project, request.target, sound), tuning.params, tuning.texts);

    return { sound: captured.sound, commands: [], captured, tuning, plugin: plugin?.name ?? sound.pluginId };
  }

  private report(target: string, done: PluginSlotDone): PluginSlotReport
  {
    const { captured, tuning } = done;
    const { applied, notApplied } = PluginTuningReport.of(captured, tuning);
    const controls: PluginControl[] = PluginControls.ordered(captured.infos, captured.pages, captured.values).filter((control) => control.main).slice(0, PluginEffectSlots.CONTROLS);

    return { target, sound: `${done.sound.slug}/${done.sound.name}`, plugin: done.plugin, applied, notApplied, controls };
  }

  private own(score: Score, project: ProjectFile, target: string, sound: ProjectPluginSound): ProjectPluginSound
  {
    const reference = `plugin/${sound.slug}/${sound.name}`;
    const places = PluginSoundSharing.places(project, { id: this.projectFiles.activeSong().id, score }, reference);
    const chain = score.effects.find((entry) => entry.target === target);
    const itself = chain?.slots.some((slot) => slot.kind === "plugin" && `plugin/${slot.arg ?? ""}` === reference) === true ? 1 : 0;

    return places - itself > 0 ? PluginSoundSharing.copy(project, sound) : sound;
  }

  private static upsert(sounds: readonly ProjectPluginSound[], added: readonly ProjectPluginSound[]): ProjectPluginSound[]
  {
    const unique = added.filter((sound, index) => !added.slice(index + 1).some((later) => later.slug === sound.slug && later.name === sound.name));

    return [...sounds.filter((entry) => !unique.some((sound) => sound.slug === entry.slug && sound.name === entry.name)), ...unique];
  }
}
