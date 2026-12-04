import { SoundRequestReader } from "@/Application/Audio/Models/SoundRequestReader";
import type { PluginHostPort } from "@/Application/Ports/Interfaces/PluginHostPort";
import { SCORE_CHAIN_PARAM_TARGET, SCORE_PLUGIN_PARAM_TARGET } from "@/Domain/Music/Score/Config/ScorePatterns";
import type { Score } from "@/Domain/Music/Score/Types/ScoreAst";
import { PLUGIN_ARTICULATION_LIMITS } from "@/Domain/Plugins/Config/PluginArticulationLimits";
import { PluginArticulationMapCodec } from "@/Domain/Plugins/Models/PluginArticulationMapCodec";
import type { PluginArticulationMap } from "@/Domain/Project/Types/PluginArticulationMap";
import type { ProjectPluginSound } from "@/Domain/Project/Types/ProjectPluginSound";

import type { PluginLibraryMacro } from "../Interfaces/PluginLibraryMacro";
import type { PluginLibraryRepositoryLike } from "../Interfaces/PluginLibraryRepositoryLike";
import type { PluginLibrarySound } from "../Interfaces/PluginLibrarySound";

export class PluginSoundLibrary
{
  private static readonly MAX_SOUNDS = 2_000;

  private readonly repository: PluginLibraryRepositoryLike | null;
  private readonly host: Pick<PluginHostPort, "keepLibraryState" | "pruneLibraryStates">;
  private sounds: readonly PluginLibrarySound[] = [];
  private maps = new Map<string, PluginArticulationMap>();
  private readonly listeners = new Set<() => void>();

  constructor(repository: PluginLibraryRepositoryLike | null, host: Pick<PluginHostPort, "keepLibraryState" | "pruneLibraryStates">)
  {
    this.repository = repository;
    this.host = host;
  }

  async load(): Promise<void>
  {
    const stored = await this.repository?.load();

    this.sounds = stored?.sounds ?? [];
    this.maps = new Map(stored?.maps ?? []);
    this.notify();
  }

  all(): readonly PluginLibrarySound[]
  {
    return this.sounds;
  }

  get(id: string): PluginLibrarySound | undefined
  {
    return this.sounds.find((sound) => sound.id === id);
  }

  defaultMap(pluginId: string): PluginArticulationMap | null
  {
    return this.maps.get(pluginId) ?? null;
  }

  async setDefaultMap(pluginId: string, map: PluginArticulationMap | null): Promise<void>
  {
    await this.repository?.putMap(pluginId, map);

    if (map === null) {
      this.maps.delete(pluginId);
    } else {
      this.maps.set(pluginId, map);
    }

    this.notify();
  }

  async save(input: {
    readonly sound: ProjectPluginSound;
    readonly pluginName: string;
    readonly name: string;
    readonly description: string;
    readonly macros: readonly PluginLibraryMacro[];
    readonly source?: string | null;
  }): Promise<PluginLibrarySound>
  {
    const source = input.source ?? null;
    const replaced = source === null ? this.named(PluginArticulationMapCodec.title(input.name)) : this.sounds.find((sound) => sound.source === source);
    const name = replaced?.name ?? (source === null ? PluginArticulationMapCodec.title(input.name) : this.freeName(input.name));

    if (name === "") {
      throw new Error("A library sound needs a name.");
    }

    if (replaced === undefined && this.sounds.length >= PluginSoundLibrary.MAX_SOUNDS) {
      throw new Error(`The library holds at most ${PluginSoundLibrary.MAX_SOUNDS} sounds.`);
    }

    if (input.sound.stateSha256 !== null) {
      await this.host.keepLibraryState(input.sound.stateSha256);
    }

    const saved: PluginLibrarySound = {
      id: replaced?.id ?? this.freeId(name),
      name,
      description: input.description.trim().slice(0, 500),
      pluginId: input.sound.pluginId,
      pluginName: input.pluginName,
      pluginVersion: input.sound.pluginVersion,
      origin: input.sound.origin,
      params: input.sound.params,
      stateSha256: input.sound.stateSha256,
      articulations: input.sound.articulations === null ? null : PluginArticulationMapCodec.decode(input.sound.articulations),
      ...(input.sound.playableRange === undefined ? {} : { playableRange: input.sound.playableRange }),
      macros: input.macros.slice(0, 16),
      source,
      updatedAt: new Date().toISOString(),
    };

    await this.repository?.put(saved);
    this.sounds = [...this.sounds.filter((sound) => sound.id !== saved.id), saved].sort((left, right) => left.name.localeCompare(right.name));
    this.notify();

    if (replaced !== undefined && replaced.stateSha256 !== null && replaced.stateSha256 !== saved.stateSha256) {
      await this.prune();
    }

    return saved;
  }

  private named(name: string): PluginLibrarySound | undefined
  {
    return this.sounds.find((sound) => sound.name.toLowerCase() === name.toLowerCase());
  }

  private freeName(name: string): string
  {
    const base = PluginArticulationMapCodec.title(name);
    let free = base;

    for (let number = 2; free !== "" && this.named(free) !== undefined; number += 1) {
      const suffix = ` ${number}`;

      free = `${PluginArticulationMapCodec.title(base.slice(0, PLUGIN_ARTICULATION_LIMITS.maxTitleLength - suffix.length))}${suffix}`;
    }

    return free;
  }

  async remove(id: string): Promise<void>
  {
    await this.repository?.remove(id);
    this.sounds = this.sounds.filter((sound) => sound.id !== id);
    this.notify();
    await this.prune();
  }

  private async prune(): Promise<void>
  {
    const kept = await this.repository?.stateHashes().catch(() => null);

    if (kept !== undefined && kept !== null) {
      await this.host.pruneLibraryStates(kept);
    }
  }

  search(text: string): readonly PluginLibrarySound[]
  {
    const tokens = text.toLowerCase().split(/[^a-z0-9]+/u).filter((token) => token.length > 1).map(SoundRequestReader.singular);

    if (tokens.length === 0) {
      return this.sounds;
    }

    const words = (value: string): string[] => value.toLowerCase().split(/[^a-z0-9]+/u).filter(Boolean).map(SoundRequestReader.singular);
    const has = (list: readonly string[], token: string): boolean => list.some((word) => word === token || (token.length >= 4 && word.includes(token)));

    return this.sounds
      .map((sound) => {
        const name = words(sound.name);
        const description = words(sound.description);
        const plugin = words(sound.pluginName);

        return { sound, score: tokens.reduce((score, token) => score + (has(name, token) ? 3 : 0) + (has(description, token) ? 2 : 0) + (has(plugin, token) ? 1 : 0), 0) };
      })
      .filter((entry) => entry.score > 0)
      .sort((left, right) => right.score - left.score)
      .map((entry) => entry.sound);
  }

  static macrosOf(score: Score, track: string, effect: boolean): PluginLibraryMacro[]
  {
    const target = effect ? SCORE_CHAIN_PARAM_TARGET : SCORE_PLUGIN_PARAM_TARGET;

    return score.macros.flatMap((macro) => {
      const param = macro.track === track ? target.exec(macro.target)?.[1] : undefined;

      return param === undefined ? [] : [{ name: macro.name, param: Number(param), range: macro.range, defaultValue: macro.defaultValue }];
    });
  }

  subscribe(listener: () => void): () => void
  {
    this.listeners.add(listener);

    return () => this.listeners.delete(listener);
  }

  private notify(): void
  {
    for (const listener of this.listeners) {
      listener();
    }
  }

  private freeId(name: string): string
  {
    const base = name
      .normalize("NFKD")
      .replace(/\p{M}+/gu, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/gu, "-")
      .replace(/^-+|-+$/gu, "")
      .slice(0, 40) || "sound";

    const taken = new Set(this.sounds.map((sound) => sound.id));
    let id = base;

    for (let number = 2; taken.has(id); number += 1) {
      id = `${base}-${number}`;
    }

    return id;
  }
}
