import { SOUND_SEARCH_NOUNS } from "@/Application/Audio/Config/SoundSearchConfig";
import { SoundRequestReader } from "@/Application/Audio/Models/SoundRequestReader";
import { INSTRUMENT_NOUN_KINDS, INSTRUMENT_ROLE_KINDS } from "@/Application/Plugins/Config/InstrumentKindsConfig";
import { PLUGIN_EFFECT_CHARACTER } from "@/Application/Plugins/Config/PluginEffectWords";
import { UNNAMED_PLUGIN_MACRO } from "@/Application/Plugins/Config/PluginMacroSynonyms";
import { PLUGIN_SOUND_WORDS } from "@/Application/Plugins/Config/PluginSoundWords";
import type { IndexedPreset } from "@/Application/Plugins/Interfaces/IndexedPreset";
import type { PluginToolServices } from "@/Application/Plugins/Interfaces/PluginToolServices";
import { PluginBrightnessScale } from "@/Application/Plugins/Models/PluginBrightnessScale";
import type { PluginIndex } from "@/Application/Plugins/Models/PluginIndex";
import { PluginKindFit } from "@/Application/Plugins/Models/PluginKindFit";
import { PluginKindNouns } from "@/Application/Plugins/Models/PluginKindNouns";
import { PluginMacroMapper } from "@/Application/Plugins/Models/PluginMacroMapper";
import { PluginPresetSearch } from "@/Application/Plugins/Models/PluginPresetSearch";
import type { InstrumentKind } from "@/Application/Plugins/Types/InstrumentKind";
import type { PluginSoundQualityTier } from "@/Application/Plugins/Types/PluginSoundQualityTier";
import type { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import type { ProjectPluginSound } from "@/Domain/Project/Types/ProjectPluginSound";

import type { PluginPresetMatch } from "../Interfaces/PluginPresetMatch";
import type { PluginSearchMacros } from "../Interfaces/PluginSearchMacros";
import type { RankedSoundCandidate } from "../Interfaces/RankedSoundCandidate";
import { PluginLibraryMatches } from "./PluginLibraryMatches";

export class PluginSoundMatcher
{
  private static readonly SEARCH_MACROS = 4;

  private readonly services: PluginToolServices;
  private readonly projectFiles: ProjectFileService;

  constructor(services: PluginToolServices, projectFiles: ProjectFileService)
  {
    this.services = services;
    this.projectFiles = projectFiles;
  }

  candidates(query: { readonly text: string; readonly role: string | null; readonly limit: number }): RankedSoundCandidate[]
  {
    const request = SoundRequestReader.read(query.text, query.role);
    const requested = { kinds: PluginKindFit.requested(request), effects: request.effects };
    const own = this.projectSounds(query).map((sound) => this.prepared(this.projectMatch(sound), sound.pluginId));
    const library = PluginLibraryMatches.search(this.services, query).map((found) => this.prepared(found.match, found.pluginId));
    const macros = new Map<string, PluginSearchMacros>();
    const presets = PluginPresetSearch.search(this.services.index, query).map((preset) => this.presetCandidate(preset, { ...requested, macros }));

    return [...own, ...library, ...presets];
  }

  private projectSounds(query: { readonly text: string; readonly role: string | null }): ProjectPluginSound[]
  {
    const sounds = this.projectFiles.current()?.pluginSounds ?? [];
    const tokens = query.text.toLowerCase().split(/[^a-z0-9]+/u).filter((token) => token.length > 1);

    if (tokens.length === 0 && query.role !== null) {
      const role = query.role;

      return sounds.filter((sound) => PluginKindFit.roles(this.services.index.profile(sound.pluginId).kinds).includes(role));
    }

    return sounds
      .map((sound) => ({ sound, score: PluginSoundMatcher.projectScore(sound, tokens) }))
      .filter((entry) => tokens.length === 0 || entry.score > 0)
      .sort((left, right) => right.score - left.score)
      .map((entry) => entry.sound);
  }

  private static projectScore(sound: ProjectPluginSound, tokens: readonly string[]): number
  {
    const words = (text: string): Set<string> => new Set(text.toLowerCase().split(/[^a-z0-9]+/u));
    const name = words(sound.name);
    const description = words(sound.description);

    return tokens.reduce((score, token) => score + (name.has(token) ? 3 : 0) + (description.has(token) ? 2 : 0), 0);
  }

  private projectMatch(sound: ProjectPluginSound): PluginPresetMatch
  {
    const plugin = this.services.index.plugin(sound.pluginId);

    return {
      id: `plugin/${sound.slug}/${sound.name}`,
      source: "plugin",
      tier: "prepared",
      plugin: plugin?.name ?? sound.pluginId,
      kind: plugin?.kind ?? "other",
      role: null,
      category: "project",
      tags: ["project", ...(sound.articulations === null ? [] : ["articulations"])],
      description: sound.description === "" ? null : sound.description,
      ...(sound.articulations === null ? {} : { articulations: Object.keys(sound.articulations.articulations) }),
      ...(sound.playableRange === undefined ? {} : { playableRange: sound.playableRange }),
      macros: [],
      macrosChecked: false,
    };
  }

  private prepared(match: PluginPresetMatch, pluginId: string): RankedSoundCandidate
  {
    const described = SoundRequestReader.tokens(match.description ?? "").map(SoundRequestReader.singular).filter((word) => SOUND_SEARCH_NOUNS.has(word));

    const searchable = this.searchable(match, { pluginId, name: "", creator: null, finished: true }, described);
    const named = PluginKindFit.roles(described.flatMap((noun) => INSTRUMENT_NOUN_KINDS[noun] ?? []));

    return { ...searchable, roles: named.length > 0 ? named : Object.keys(INSTRUMENT_ROLE_KINDS), tier: "prepared", entry: match };
  }

  private presetCandidate(
    preset: IndexedPreset,
    requested: { readonly kinds: ReadonlySet<InstrumentKind>; readonly effects: boolean; readonly macros: Map<string, PluginSearchMacros> },
  ): RankedSoundCandidate
  {
    const tier = PluginPresetSearch.tier(this.services.index, preset, requested);
    const match = this.presetMatch(preset, tier, requested.macros);
    const finished = PluginPresetSearch.finished(preset);

    return { ...this.searchable(match, { pluginId: this.services.index.presetHost(preset) ?? preset.pluginId, name: preset.name, creator: preset.creator, finished }, []), tier, entry: match };
  }

  private searchable(
    match: PluginPresetMatch,
    source: { readonly pluginId: string; readonly name: string; readonly creator: string | null; readonly finished: boolean },
    nouns: readonly string[],
  ): Pick<RankedSoundCandidate, "id" | "roles" | "tags" | "description">
  {
    const own = [match.category ?? "", ...match.tags];
    const kindNouns = source.finished ? PluginKindNouns.of(this.services.index.profile(source.pluginId), `${match.id} ${own.join(" ")}`) : [];
    const tags = [...new Set([...own, ...(match.character ?? []), ...kindNouns, ...nouns].filter((tag) => tag !== ""))];
    const description = [source.name, match.description ?? "", match.plugin, source.creator ?? ""].filter((part) => part !== "").join(" ");

    const roles = match.role === null ? PluginKindFit.roles(this.services.index.profile(source.pluginId).kinds) : [match.role];

    return { id: match.id, roles, tags, description };
  }

  private static character(index: Pick<PluginIndex, "allPresets">, preset: IndexedPreset): string[] | null
  {
    const { descriptors, effect } = preset;

    if (effect !== undefined) {
      return Object.entries(PLUGIN_EFFECT_CHARACTER).filter(([, holds]) => holds(effect)).map(([word]) => word);
    }

    if (descriptors === null) {
      return null;
    }

    const scale = PluginBrightnessScale.of(index, preset.role);

    return Object.entries(PLUGIN_SOUND_WORDS).filter(([, holds]) => holds(descriptors, scale)).map(([word]) => word);
  }

  private presetMatch(preset: IndexedPreset, tier: PluginSoundQualityTier, cache: Map<string, PluginSearchMacros>): PluginPresetMatch
  {
    const plugin = this.services.index.plugin(preset.pluginId);
    const character = PluginSoundMatcher.character(this.services.index, preset);
    const { macros, numbered } = cache.get(preset.pluginId) ?? this.searchMacros(preset.pluginId, cache);

    const rating = this.services.index.presetProfile(preset).rating;

    return {
      id: preset.id,
      source: "plugin",
      tier: PluginSoundMatcher.exposed(tier),
      ...(rating === null ? {} : { rated: rating }),
      plugin: plugin?.name ?? preset.pluginId,
      kind: plugin?.kind ?? "other",
      role: preset.role,
      category: preset.category,
      tags: preset.tags,
      description: preset.description,
      ...(character === null ? {} : { character }),
      macros,
      ...(numbered === 0 ? {} : { macrosNote: `${numbered} more macros the plugin only numbers (Macro 1…); set_sound binds the audible ones under the preset's own names` }),
      macrosChecked: false,
    };
  }

  private searchMacros(pluginId: string, cache: Map<string, PluginSearchMacros>): PluginSearchMacros
  {
    const plugin = this.services.index.plugin(pluginId);
    const target = plugin?.kind === "effect" ? "chain" : "sound";
    const defaults = new Map((plugin?.params ?? []).map((param) => [param.id, param.default]));
    const proposed = PluginMacroMapper.propose(plugin?.params ?? [], defaults);
    const named = proposed.filter((candidate) => !UNNAMED_PLUGIN_MACRO.test(candidate.name));

    const macros = named.slice(0, PluginSoundMatcher.SEARCH_MACROS).map((candidate) => ({
      name: candidate.name,
      target: `${target}.param:${candidate.id}`,
    }));

    const found = { macros, numbered: proposed.length - named.length };

    cache.set(pluginId, found);

    return found;
  }

  private static exposed(tier: PluginSoundQualityTier): PluginPresetMatch["tier"]
  {
    switch (tier) {
      case "prepared":
      case "unfinished":
      case "effect":
        return tier;

      default:
        return "plugin";
    }
  }
}
