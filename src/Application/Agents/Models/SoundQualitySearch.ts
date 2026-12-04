import { SoundPresetCatalog } from "@/Application/Audio/Config/SoundPresets";
import type { SoundPreset } from "@/Application/Audio/Interfaces/SoundPreset";
import type { SoundRequest } from "@/Application/Audio/Interfaces/SoundRequest";
import { SoundQualityRanks } from "@/Application/Audio/Models/SoundQualityRanks";
import { SoundRequestReader } from "@/Application/Audio/Models/SoundRequestReader";
import { SoundSearchRanker } from "@/Application/Audio/Models/SoundSearchRanker";
import { USER_PACK_PREFIX } from "@/Application/Content/Config/UserLibraryConfig";
import { PluginNameMatch } from "@/Application/Plugins/Models/PluginNameMatch";

import type { RankedSoundCandidate } from "../Interfaces/RankedSoundCandidate";
import type { MusicToolContext } from "./MusicToolContext";
import { SoundEffectCandidates } from "./SoundEffectCandidates";
import { SoundPresetEntry } from "./SoundPresetEntry";

export class SoundQualitySearch
{
  private static readonly PLUGIN_CANDIDATES = 24;

  static search(context: MusicToolContext, query: { readonly text: string; readonly role: string | null; readonly source: string | null; readonly limit: number }): RankedSoundCandidate[]
  {
    const plugins = Math.max(query.limit * 3, SoundQualitySearch.PLUGIN_CANDIDATES);

    return SoundQualitySearch.ranked(context, { ...query, plugins }).slice(0, query.limit);
  }

  static ranked(context: MusicToolContext, query: { readonly text: string; readonly role: string | null; readonly source: string | null; readonly plugins: number }): RankedSoundCandidate[]
  {
    const request = SoundRequestReader.read(query.text, query.role);
    const library = query.source === "plugin" ? [] : [...SoundEffectCandidates.of(context, query), ...SoundQualitySearch.library(context, query)];
    const wantsPlugins = query.source === null || query.source === "plugin";
    const plugins = wantsPlugins ? context.plugins?.candidates({ text: query.text, role: query.role, limit: query.plugins }) ?? [] : [];
    const candidates = [...library, ...plugins];

    if (request.tokens.length === 0) {
      return SoundQualitySearch.namedFirst(context, query.text, SoundQualitySearch.byTier(candidates, request));
    }

    const ranked = SoundSearchRanker.rank(request, candidates, (candidate, read) => SoundQualityRanks.rank(candidate.tier, read));

    return SoundQualitySearch.namedFirst(context, query.text, ranked);
  }

  private static namedFirst(context: MusicToolContext, text: string, ranked: readonly RankedSoundCandidate[]): RankedSoundCandidate[]
  {
    const plugins = context.plugins?.index().allPlugins() ?? [];
    const named = PluginNameMatch.named(plugins, text).ids;

    if (named.size === 0) {
      return [...ranked];
    }

    const names = new Set(plugins.filter((plugin) => named.has(plugin.id)).map((plugin) => plugin.name));
    const isNamed = (candidate: RankedSoundCandidate): boolean => "plugin" in candidate.entry && names.has(candidate.entry.plugin);

    return [...ranked.filter(isNamed), ...ranked.filter((candidate) => !isNamed(candidate))];
  }

  private static library(context: MusicToolContext, query: { readonly text: string; readonly role: string | null; readonly source: string | null }): RankedSoundCandidate[]
  {
    return SoundPresetCatalog.search(query.text, context.contentLibrary())
      .filter((preset) => query.role === null || preset.roles.includes(query.role))
      .filter((preset) => SoundQualitySearch.fromSource(preset, query.source))
      .map((preset) => ({ id: preset.id, roles: preset.roles, tags: preset.tags, description: preset.description, tier: SoundQualityRanks.ofPreset(preset), entry: SoundPresetEntry.of(preset) }));
  }

  private static fromSource(preset: SoundPreset, source: string | null): boolean
  {
    if (source === "user") {
      return preset.requires?.packId.startsWith(USER_PACK_PREFIX) === true;
    }

    return source === null || source === "plugin" || (preset.requires === undefined ? "synth" : "sampled") === source;
  }

  private static byTier(candidates: readonly RankedSoundCandidate[], request: SoundRequest): RankedSoundCandidate[]
  {
    return candidates
      .map((candidate, order) => ({ candidate, order, rank: SoundQualityRanks.rank(candidate.tier, request) }))
      .sort((left, right) => left.rank - right.rank || left.order - right.order)
      .map((entry) => entry.candidate);
  }
}
