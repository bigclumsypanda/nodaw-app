import type { SoundPreset } from "@/Application/Audio/Interfaces/SoundPreset";
import type { SoundResolution } from "@/Application/Audio/Interfaces/SoundResolution";
import type { SoundResolutionWithContent } from "@/Application/Audio/Interfaces/SoundResolutionWithContent";
import { InstalledSoundPresetBuilder } from "@/Application/Audio/Models/InstalledSoundPresetBuilder";
import { SoundQualityRanks } from "@/Application/Audio/Models/SoundQualityRanks";
import { SoundSearchRanker } from "@/Application/Audio/Models/SoundSearchRanker";
import { USER_PACK_PREFIX } from "@/Application/Content/Config/UserLibraryConfig";
import type { ContentLookup } from "@/Application/Content/Interfaces/ContentLookup";
import { InstalledSoundId } from "@/Application/Content/Models/InstalledSoundId";

import { SOUND_PRESETS } from "./SoundPresetsData";
import { GM_TIER } from "./SoundTiers";

export class SoundPresetCatalog
{
  static get presets(): readonly SoundPreset[]
  {
    return SOUND_PRESETS;
  }

  static available(content: ContentLookup): readonly SoundPreset[]
  {
    return [
      ...content.instruments().map((installed) => InstalledSoundPresetBuilder.build(installed)),
      ...SOUND_PRESETS.filter((preset) => preset.requires === undefined),
    ];
  }

  private static readonly ROLE_DEFAULTS: Readonly<Record<string, string>> = {
    bass: "synth/sub-bass",
    pad: "synth/warm-pad",
    keys: "synth/e-piano",
    lead: "synth/saw-lead",
    arp: "synth/delay-pluck",
    drums: "drum/kit-trap",
    fx: "synth/riser",
  };

  private static readonly SAMPLED_ROLE_DEFAULTS: Readonly<Record<string, readonly string[]>> = {
    keys: ["salamander/grand"],
    bass: ["blue-bass/fingered", "growly-bass/clean"],
    drums: ["naked-drums/kit", "karoryfer-drums/kit", "big-rusty-drums/kit", "virtuosity-drums/kit", "uzu-kits/electro", "sonic-pi-kits/house"],
  };

  static resolve(sound: string | null | undefined, role: string): SoundResolution
  {
    const reference = sound?.trim();

    if (reference !== undefined && reference !== "") {
      const direct = SOUND_PRESETS.find((preset) => preset.id === reference);

      if (direct !== undefined) {
        return { preset: direct, substitution: null };
      }

      const fallback = SoundPresetCatalog.roleFallback(role);

      return {
        preset: fallback,
        substitution: {
          requested: reference,
          resolved: fallback.id,
          reason: InstalledSoundId.instrumentId(reference) !== null || reference.startsWith("sampler/") ? "not-shipped" : "unknown",
        },
      };
    }

    return { preset: SoundPresetCatalog.roleFallback(role), substitution: null };
  }

  private static roleFallback(role: string): SoundPreset
  {
    const fallbackId = SoundPresetCatalog.ROLE_DEFAULTS[role] ?? "synth/warm-pad";

    return SOUND_PRESETS.find((preset) => preset.id === fallbackId)
      ?? SOUND_PRESETS[0]!;
  }

  static resolveWithContent(sound: string | null | undefined, role: string, content: ContentLookup | null): SoundResolutionWithContent
  {
    const defaultInstrument = SoundPresetCatalog.sampledRoleDefault(role, content);
    const reference = sound?.trim() || (defaultInstrument === null ? null : `sfz/${defaultInstrument}`);
    const instrumentId = reference === null || reference === undefined ? null : InstalledSoundId.instrumentId(reference);
    const installedSound = instrumentId === null ? null : content?.instrument(instrumentId) ?? null;

    const resolution = installedSound === null ? SoundPresetCatalog.resolve(sound, role) : { preset: InstalledSoundPresetBuilder.build(installedSound), substitution: null };

    if (installedSound !== null) {
      return {
        preset: resolution.preset,
        substitution: null,
        dependency: { id: installedSound.pack.id, version: installedSound.pack.version, hash: installedSound.pack.hash },
        gainDb: installedSound.instrument.gainDb,
        path: `${installedSound.pack.id}/${installedSound.instrument.path}`,
      };
    }

    const missingId = InstalledSoundId.instrumentId(sound ?? "");
    const reason = missingId?.startsWith(USER_PACK_PREFIX) === true ? "missing-user-library" : "missing-pack";

    return {
      preset: resolution.preset,
      substitution: missingId !== null ? { requested: sound?.trim() ?? "", resolved: resolution.preset.id, reason } : resolution.substitution,
      dependency: null,
      gainDb: 0,
      path: null,
    };
  }

  private static sampledRoleDefault(role: string, content: ContentLookup | null): string | null
  {
    if (content === null) {
      return null;
    }

    return (SoundPresetCatalog.SAMPLED_ROLE_DEFAULTS[role] ?? []).find((id) => content.instrument(id) !== null) ?? null;
  }

  static search(query: string, content: ContentLookup | null = null): readonly SoundPreset[]
  {
    const tokens = SoundPresetCatalog.tokenize(query);
    const offered = content === null ? SOUND_PRESETS : SoundPresetCatalog.available(content).filter((preset) => SoundPresetCatalog.offered(preset, content));
    const recordedKit = offered.some((preset) => preset.drumMap !== undefined && preset.requires !== undefined);
    const presets = recordedKit ? offered.filter((preset) => preset.fallback !== true) : offered;

    if (tokens.length === 0) {
      return presets;
    }

    return SoundSearchRanker.rank(query, presets, (preset, request) => SoundQualityRanks.rank(SoundQualityRanks.ofPreset(preset), request));
  }

  private static offered(preset: SoundPreset, content: ContentLookup): boolean
  {
    return preset.requires === undefined || (content.offered(preset.requires.packId) && content.offeredSound(preset.id));
  }

  static tierRank(preset: SoundPreset): number
  {
    if (preset.tier === GM_TIER) {
      return preset.tags.includes("electronic") ? 4 : 2;
    }

    if (preset.requires !== undefined) {
      return 0;
    }

    return preset.tags.includes("modelled") ? 1 : 3;
  }

  static queryScore(query: string, text: string): number
  {
    const haystack = SoundPresetCatalog.normalize(text);

    return SoundPresetCatalog.tokenize(query).filter((token) => haystack.includes(token)).length;
  }

  private static tokenize(query: string): readonly string[]
  {
    return SoundPresetCatalog.normalize(query)
      .split(/\s+/u)
      .filter((token) => token.length >= 2);
  }

  private static normalize(text: string): string
  {
    return text.toLowerCase().replace(/[-/]/gu, " ");
  }
}
