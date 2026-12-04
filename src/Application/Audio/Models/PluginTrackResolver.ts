import type { InsertPlan } from "@/Application/Audio/Types/InsertPlan";
import type { InstalledPlugin } from "@/Application/Ports/Interfaces/InstalledPlugin";
import { SCORE_CHAIN_PARAM_TARGET, SCORE_PLUGIN_PARAM_TARGET, SCORE_PLUGIN_SOUND_REFERENCE } from "@/Domain/Music/Score/Config/ScorePatterns";
import { FxChainTarget } from "@/Domain/Music/Score/Models/FxChainTarget";
import { FxSlotMacroValues } from "@/Domain/Music/Score/Models/FxSlotMacroValues";
import { MacroValue } from "@/Domain/Music/Score/Models/MacroValue";
import type { MacroDef } from "@/Domain/Music/Score/Types/ScoreAst";
import type { ProjectPluginSound } from "@/Domain/Project/Types/ProjectPluginSound";

import type { PluginTrackInput } from "../Interfaces/PluginTrackInput";
import type { PluginTrackResolution } from "../Interfaces/PluginTrackResolution";
import { HashLane } from "./HashLane";
import { PluginNodes } from "./PluginNodes";

export class PluginTrackResolver
{
  static resolve(input: PluginTrackInput): PluginTrackResolution
  {
    const match = SCORE_PLUGIN_SOUND_REFERENCE.exec(input.sound);
    const pluginId = input.score.plugins.find((plugin) => plugin.slug === match?.[1])?.id;
    const sound = input.sources.sounds.find((candidate) => candidate.slug === match?.[1] && candidate.name === match?.[2]);

    if (match === null || pluginId === undefined || sound === undefined || sound.pluginId !== pluginId) {
      PluginTrackResolver.warn(input, "unknown", `track \`${input.track}\`: plugin sound \`${input.sound}\` is not in the project; using the role default.`);

      return { instrument: null };
    }

    const params = PluginTrackResolver.params(sound, input.score.macros.filter((macro) => macro.track === input.track));
    const fingerprint = PluginTrackResolver.fingerprint(input, sound, params);
    const installed = input.sources.installed.get(pluginId);

    input.fingerprints.set(input.track, fingerprint);

    if (installed !== undefined) {
      const locked = input.sources.locks.find((lock) => lock.id === pluginId);

      if (locked !== undefined && locked.version !== installed.version) {
        input.warnings.push({
          kind: "plugin",
          track: input.track,
          requested: locked.version,
          resolved: installed.version,
          reason: "plugin-version",
          message: `track \`${input.track}\`: plugin ${installed.name} is version ${installed.version}; the project was made with ${locked.version} and may sound different.`,
        });
      }

      input.locks.set(pluginId, { id: pluginId, version: installed.version, vendor: installed.vendor, name: installed.name, format: installed.format });

      return { instrument: PluginTrackResolver.instrument(input.track, sound, installed, params) };
    }

    return PluginTrackResolver.missing(input, pluginId, fingerprint);
  }

  static chain(input: PluginTrackInput): { inserts: InsertPlan[]; makeupDb: number }
  {
    const macros = input.score.macros.filter((macro) => macro.track === input.track);
    const insert = PluginTrackResolver.effect(input, "chain", (sound) => PluginTrackResolver.params(sound, macros, SCORE_CHAIN_PARAM_TARGET));

    return { inserts: insert === null ? [] : [insert], makeupDb: 0 };
  }

  static fxSlot(input: PluginTrackInput, slot: number): InsertPlan | null
  {
    const macros = FxSlotMacroValues.of(input.score, input.track, slot);

    return PluginTrackResolver.effect(input, `fx${slot}`, (sound) => ({ ...sound.params, ...Object.fromEntries([...macros].map(([id, value]) => [String(id), value])) }));
  }

  private static effect(input: PluginTrackInput, insert: string, valuesOf: (sound: ProjectPluginSound) => Record<string, number>): InsertPlan | null
  {
    const match = SCORE_PLUGIN_SOUND_REFERENCE.exec(input.sound);
    const pluginId = input.score.plugins.find((plugin) => plugin.slug === match?.[1])?.id;
    const sound = input.sources.sounds.find((candidate) => candidate.slug === match?.[1] && candidate.name === match?.[2]);
    const owner = PluginTrackResolver.owner(input.track);

    if (match === null || pluginId === undefined || sound === undefined || sound.pluginId !== pluginId) {
      PluginTrackResolver.warn(input, "unknown", `${owner}: plugin effect \`${input.sound}\` is not in the project; the chain plays without it.`);

      return null;
    }

    const installed = input.sources.installed.get(pluginId);

    if (installed === undefined) {
      PluginTrackResolver.warn(input, "missing-plugin", `${owner}: plugin effect ${pluginId} is not installed; the chain plays without it.`, pluginId);

      return null;
    }

    input.locks.set(pluginId, { id: pluginId, version: installed.version, vendor: installed.vendor, name: installed.name, format: installed.format });

    const plan = PluginTrackResolver.instrument(input.track, sound, installed, valuesOf(sound));

    return { kind: "clapFx", params: { ...(plan?.params as Record<string, unknown>), node: PluginNodes.insert(input.track, insert) } };
  }

  private static owner(target: string): string
  {
    return FxChainTarget.of(target)?.kind === "track" ? `track \`${target}\`` : `\`fx ${target}\``;
  }

  private static instrument(track: string, sound: ProjectPluginSound, installed: InstalledPlugin, params: Record<string, number>): PluginTrackResolution["instrument"]
  {
    return {
      kind: "clap",
      gainDb: 0,
      params: {
        pluginId: installed.id,
        version: installed.version,
        file: installed.file,
        ...(sound.stateSha256 === null ? {} : { stateRef: sound.stateSha256 }),
        ...PluginTrackResolver.preset(sound),
        params,
        node: PluginNodes.owner(track),
      },
    };
  }

  private static preset(sound: ProjectPluginSound): Record<string, unknown>
  {
    if (sound.stateSha256 !== null || sound.origin === null) {
      return {};
    }

    const { file, key } = sound.origin;

    return { preset: { ...(file === null ? {} : { file }), ...(key === null ? {} : { key }) } };
  }

  private static missing(input: PluginTrackInput, pluginId: string, fingerprint: string): PluginTrackResolution
  {
    const lock = input.sources.locks.find((entry) => entry.id === pluginId);
    const where = lock === undefined ? pluginId : `${lock.name} by ${lock.vendor} (${pluginId}, version ${lock.version})`;
    const frozen = input.sources.frozen.find((stem) => stem.track === input.track);

    if (frozen !== undefined && frozen.fingerprint === fingerprint) {
      PluginTrackResolver.warn(input, "missing-plugin", `track \`${input.track}\`: plugin ${where} is not installed; playing the track's frozen stem (its inserts and mix still play live).`, pluginId);

      return { instrument: { kind: "stem", gainDb: 0, params: { path: `@frozen/${frozen.hash}.wav` } } };
    }

    const stale = frozen === undefined ? "" : " Its frozen stem no longer matches the track.";

    PluginTrackResolver.warn(
      input,
      "missing-plugin",
      `track \`${input.track}\`: plugin ${where} is not installed; playing the role default.${stale} Install the plugin to hear the track as written.`,
      pluginId,
    );

    return { instrument: null };
  }

  static params(sound: ProjectPluginSound, macros: readonly MacroDef[], target: RegExp = SCORE_PLUGIN_PARAM_TARGET): Record<string, number>
  {
    const params: Record<string, number> = { ...sound.params };

    for (const macro of macros) {
      const id = target.exec(macro.target)?.[1];
      const value = MacroValue.of(macro);

      if (id !== undefined && value !== null) {
        params[id] = value;
      }
    }

    return params;
  }

  private static fingerprint(input: PluginTrackInput, sound: ProjectPluginSound, params: Record<string, number>): string
  {
    const first = new HashLane(0x811c9dc5);
    const second = new HashLane(0x811c9dc5 ^ 0x5bd1e995);
    const events = input.performed.events.filter((event) => event.source.track === input.track);

    const parts = [
      JSON.stringify({ pluginId: sound.pluginId, state: sound.stateSha256, origin: sound.origin, params }),
      JSON.stringify(events),
      JSON.stringify({ tempo: input.score.header.tempo, meter: [input.score.header.meterNum, input.score.header.meterDen], sections: input.score.sections, tpq: input.performed.ticksPerQuarter }),
    ];

    for (const part of parts) {
      first.string(part);
      second.string(part);
      second.number(part.length);
    }

    return `${first.hex()}${second.hex()}`;
  }

  private static warn(input: PluginTrackInput, reason: "unknown" | "missing-plugin", message: string, pluginId?: string): void
  {
    input.warnings.push({ kind: "soundSubstitution", track: input.track, requested: input.sound, resolved: "", reason, message, ...(pluginId === undefined ? {} : { pluginId }) });
  }
}
