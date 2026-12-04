import type { PluginHostPort } from "@/Application/Ports/Interfaces/PluginHostPort";
import type { Score } from "@/Domain/Music/Score/Types/ScoreAst";
import type { ProjectFile } from "@/Domain/Project/Interfaces/ProjectFile";
import type { ProjectPluginSound } from "@/Domain/Project/Types/ProjectPluginSound";
import type { ScoreCommand } from "@/Domain/Transactions/Types/ScoreCommand";

import { PLUGIN_MACRO_LIMITS } from "../Config/PluginMacroSynonyms";
import type { CapturedSoundResult } from "../Interfaces/CapturedSoundResult";
import type { PluginAssignment } from "../Interfaces/PluginAssignment";
import type { PluginEffectTuning } from "../Interfaces/PluginEffectTuning";
import type { PluginMacroCandidate } from "../Interfaces/PluginMacroCandidate";
import type { PluginIndex } from "./PluginIndex";
import { PluginMacroMapper } from "./PluginMacroMapper";
import type { PluginSoundLibrary } from "./PluginSoundLibrary";
import type { PluginSoundService } from "./PluginSoundService";
import { PresetOrigin } from "./PresetOrigin";

export class PluginPresetAssigner
{
  private readonly index: PluginIndex;
  private readonly sounds: PluginSoundService;
  private readonly host: Pick<PluginHostPort, "pluginMacroAudibility">;
  private readonly maps: Pick<PluginSoundLibrary, "defaultMap"> | null;

  constructor(index: PluginIndex, sounds: PluginSoundService, host: Pick<PluginHostPort, "pluginMacroAudibility">, maps: Pick<PluginSoundLibrary, "defaultMap"> | null = null)
  {
    this.index = index;
    this.sounds = sounds;
    this.host = host;
    this.maps = maps;
  }

  isPreset(id: string): boolean
  {
    return this.index.preset(id) !== undefined;
  }

  async prepare(score: Score, project: ProjectFile, track: string, presetId: string): Promise<PluginAssignment>
  {
    const preset = this.index.preset(presetId);
    const plugin = preset === undefined ? undefined : this.index.plugin(preset.pluginId);

    if (preset === undefined || plugin === undefined || !this.index.usable(plugin.id)) {
      throw new Error(`Plugin preset \`${presetId}\` is not available; call find_sounds with source=plugin.`);
    }

    const declared = score.plugins.find((entry) => entry.id === plugin.id)?.slug;
    const alias = declared ?? PluginPresetAssigner.free(plugin.slug, new Set(score.plugins.map((entry) => entry.slug)));
    const used = new Set(project.pluginSounds.filter((sound) => sound.slug === alias).map((sound) => sound.name));
    const name = PluginPresetAssigner.free(presetId.slice(presetId.lastIndexOf("/") + 1), used);
    const created = await this.sounds.create({ slug: alias, name, pluginId: plugin.id, origin: PresetOrigin.of(preset), params: {}, articulations: this.maps?.defaultMap(plugin.id) ?? null });
    const effect = plugin.kind === "effect";
    const proposed = PluginMacroMapper.propose(created.infos, created.values, PluginPresetAssigner.reserved(score, track, effect));
    const macros = await this.audible(proposed, created.sound.pluginId, plugin.path, created.sound.stateSha256, preset);
    const target = effect ? "chain" : "sound";

    const commands: ScoreCommand[] = [
      ...(declared === undefined ? [{ kind: "setPlugin" as const, slug: alias, id: plugin.id }] : []),
      ...PluginPresetAssigner.retarget(score, track, `plugin/${alias}/${name}`, effect),
      ...macros.map((macro) => ({
        kind: "setMacro" as const,
        track,
        name: macro.name,
        target: `${target}.param:${macro.id}`,
        range: `${PluginPresetAssigner.number(macro.min)}..${PluginPresetAssigner.number(macro.max)}`,
        curve: null,
        defaultValue: PluginPresetAssigner.number(Math.min(Math.max(macro.value, macro.min), macro.max)),
      })),
    ];

    return { commands, sound: created.sound, macros, limited: created.limited, effect };
  }

  async captureEffect(score: Score, project: ProjectFile, presetId: string, tuning: PluginEffectTuning = { params: {}, texts: {} }): Promise<CapturedSoundResult>
  {
    const preset = this.index.preset(presetId);
    const plugin = preset === undefined ? undefined : this.index.plugin(preset.pluginId);

    if (preset === undefined || plugin?.kind !== "effect" || !this.index.usable(plugin.id)) {
      throw new Error(`Plugin effect \`${presetId}\` is not available.`);
    }

    const alias = score.plugins.find((entry) => entry.id === plugin.id)?.slug ?? plugin.slug;
    const name = PluginPresetAssigner.free(presetId.slice(presetId.lastIndexOf("/") + 1), PluginPresetAssigner.names(project, alias));

    return this.sounds.create({ slug: alias, name, pluginId: plugin.id, origin: PresetOrigin.of(preset), params: tuning.params, texts: tuning.texts, articulations: null });
  }

  static effectSlot(score: Score, project: ProjectFile, track: string, captured: ProjectPluginSound): { readonly commands: readonly ScoreCommand[]; readonly sound: ProjectPluginSound }
  {
    const declared = score.plugins.find((entry) => entry.id === captured.pluginId)?.slug;
    const alias = declared ?? PluginPresetAssigner.free(captured.slug, new Set(score.plugins.map((entry) => entry.slug)));
    const sound = { ...captured, slug: alias, name: PluginPresetAssigner.free(captured.name, PluginPresetAssigner.names(project, alias)) };
    const slots = score.effects.find((chain) => chain.target === track)?.slots ?? [];
    const slot = { kind: "plugin", name: null, bypass: false, arg: `${alias}/${sound.name}`, bands: [], flags: [], params: {}, words: {} };

    const commands: ScoreCommand[] = [
      ...(declared === undefined ? [{ kind: "setPlugin" as const, slug: alias, id: captured.pluginId }] : []),
      { kind: "setEffects", target: track, slots: [...slots, slot] },
    ];

    return { commands, sound };
  }

  private static names(project: ProjectFile, alias: string): Set<string>
  {
    return new Set(project.pluginSounds.filter((sound) => sound.slug === alias).map((sound) => sound.name));
  }

  static retarget(score: Score, track: string, reference: string, effect: boolean): ScoreCommand[]
  {
    const prefix = effect ? "chain.param:" : "sound.param:";
    const stale = score.macros.filter((macro) => macro.track === track && macro.target.startsWith(prefix));

    return [
      ...stale.map((macro) => ({ kind: "removeMacro" as const, track, name: macro.name })),
      effect ? { kind: "setTrack", track, chain: reference } : { kind: "setTrack", track, sound: reference },
    ];
  }

  static reserved(score: Score, track: string, effect: boolean): Set<string>
  {
    const replaced = effect ? "chain.param:" : "sound.";

    return new Set(score.macros.filter((macro) => macro.track === track && !macro.target.startsWith(replaced)).map((macro) => macro.name));
  }

  private async audible(
    candidates: readonly PluginMacroCandidate[],
    pluginId: string,
    file: string,
    stateRef: string | null,
    preset: { readonly location: string | null; readonly loadKey: string | null },
  ): Promise<PluginMacroCandidate[]>
  {
    if (candidates.length === 0) {
      return [];
    }

    const source = { pluginId, file, stateRef, origin: stateRef === null ? PresetOrigin.of(preset) : null };
    const results = await this.host.pluginMacroAudibility(source, candidates.slice(0, PLUGIN_MACRO_LIMITS.max).map(({ id, min, max }) => ({ id, min, max })));
    const audible = new Set(results.filter((result) => result.audible).map((result) => result.id));

    return candidates.filter((candidate) => audible.has(candidate.id));
  }

  static free(name: string, taken: ReadonlySet<string>): string
  {
    let candidate = name;

    for (let index = 2; taken.has(candidate); index += 1) {
      candidate = `${name.slice(0, 28)}-${index}`;
    }

    return candidate;
  }

  private static number(value: number): string
  {
    return String(Number(value.toFixed(6)));
  }
}
