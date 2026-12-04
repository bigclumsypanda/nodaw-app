import type { PluginIndex } from "@/Application/Plugins/Models/PluginIndex";
import { PluginParamTuning } from "@/Application/Plugins/Models/PluginParamTuning";
import type { PluginSoundService } from "@/Application/Plugins/Models/PluginSoundService";
import { PluginSoundSharing } from "@/Application/Plugins/Models/PluginSoundSharing";
import type { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import type { MacroDef, Score } from "@/Domain/Music/Score/Types/ScoreAst";
import type { ProjectFile } from "@/Domain/Project/Interfaces/ProjectFile";
import type { ProjectPluginSound } from "@/Domain/Project/Types/ProjectPluginSound";
import type { ScoreCommand } from "@/Domain/Transactions/Types/ScoreCommand";

import type { PluginTunedSound } from "../Interfaces/PluginTunedSound";
import { PluginTuningReport } from "./PluginTuningReport";

export class PluginSoundTuner
{
  private readonly index: PluginIndex;
  private readonly sounds: PluginSoundService;
  private readonly projectFiles: ProjectFileService;

  constructor(index: PluginIndex, sounds: PluginSoundService, projectFiles: ProjectFileService)
  {
    this.index = index;
    this.sounds = sounds;
    this.projectFiles = projectFiles;
  }

  async tune(
    score: Score,
    project: ProjectFile,
    request: { readonly track: string; readonly sound: ProjectPluginSound; readonly params: Readonly<Record<string, unknown>> },
  ): Promise<{ readonly sound: ProjectPluginSound | null; readonly commands: readonly ScoreCommand[]; readonly report: PluginTunedSound }>
  {
    const { track, sound } = request;
    const plugin = this.index.plugin(sound.pluginId);
    const tuning = PluginParamTuning.resolve(request.params, plugin?.params ?? []);
    const reference = `plugin/${sound.slug}/${sound.name}`;

    if (plugin?.kind === "effect") {
      return {
        sound: null,
        commands: [],
        report: { track, sound: reference, applied: [], notApplied: Object.keys(request.params).map((param) => ({ param, reason: "An effect plugin's values are set with set_effects." })) },
      };
    }

    if (tuning.named.length === 0) {
      return { sound: null, commands: [], report: { track, sound: reference, applied: [], notApplied: tuning.notApplied } };
    }

    const own = this.own(score, project, track, sound);
    const captured = await this.sounds.change(own, tuning.params, tuning.texts);
    const tuned = `plugin/${captured.sound.slug}/${captured.sound.name}`;
    const unread = new Set(captured.unread);

    const values = new Map(
      tuning.named.filter((entry) => !unread.has(entry.id)).flatMap((entry) => {
        const value = captured.values.get(entry.id);

        return value === undefined ? [] : [[entry.id, value] as const];
      }),
    );

    const commands: ScoreCommand[] = [
      ...(tuned === reference ? [] : [{ kind: "setTrack" as const, track, sound: tuned }]),
      ...score.macros.filter((macro) => macro.track === track).flatMap((macro) => PluginSoundTuner.startAt(macro, values)),
    ];

    return { sound: captured.sound, commands, report: { track, sound: tuned, ...PluginTuningReport.of(captured, tuning) } };
  }

  private own(score: Score, project: ProjectFile, track: string, sound: ProjectPluginSound): ProjectPluginSound
  {
    const reference = `plugin/${sound.slug}/${sound.name}`;
    const places = PluginSoundSharing.places(project, { id: this.projectFiles.activeSong().id, score }, reference);
    const itself = [...score.tracks, ...score.layers].some((entry) => entry.name === track && entry.sound === reference) ? 1 : 0;

    return places - itself > 0 ? PluginSoundSharing.copy(project, sound) : sound;
  }

  private static startAt(macro: MacroDef, values: ReadonlyMap<number, number>): ScoreCommand[]
  {
    const id = /^sound\.param:(\d+)$/u.exec(macro.target)?.[1];
    const value = id === undefined ? undefined : values.get(Number(id));

    if (value === undefined) {
      return [];
    }

    const [low, high] = (macro.range ?? "").split("..").map(Number);
    let range = macro.range;

    if (low !== undefined && high !== undefined && Number.isFinite(low) && Number.isFinite(high)) {
      range = `${PluginSoundTuner.number(Math.min(low, value))}..${PluginSoundTuner.number(Math.max(high, value))}`;
    }

    return [{ kind: "setMacro", track: macro.track, name: macro.name, target: macro.target, range, curve: macro.curve, defaultValue: PluginSoundTuner.number(value) }];
  }

  private static number(value: number): string
  {
    return String(Number(value.toFixed(6)));
  }
}
