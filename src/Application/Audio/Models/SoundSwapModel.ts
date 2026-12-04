import { SoundPresetCatalog } from "@/Application/Audio/Config/SoundPresets";
import type { SoundPreset } from "@/Application/Audio/Interfaces/SoundPreset";
import type { ContentLookup } from "@/Application/Content/Interfaces/ContentLookup";
import { InstalledSoundId } from "@/Application/Content/Models/InstalledSoundId";
import type { PerformedScore } from "@/Domain/Music/Expansion/Types/PerformedTypes";
import type { Score } from "@/Domain/Music/Score/Types/ScoreAst";
import type { ScoreCommand } from "@/Domain/Transactions/Types/ScoreCommand";

import { SOUND_SWAP } from "../Config/SoundSwapConfig";
import type { SoundSwapInput } from "../Interfaces/SoundSwapInput";
import type { SoundSwapOption } from "../Interfaces/SoundSwapOption";
import type { SoundSwapSource } from "../Interfaces/SoundSwapSource";
import type { SoundSwapTarget } from "../Interfaces/SoundSwapTarget";
import type { SoundSwapView } from "../Interfaces/SoundSwapView";

export class SoundSwapModel
{
  static build({ score, performed, track, content, anchor }: SoundSwapInput): SoundSwapView
  {
    const target = SoundSwapModel.target(score, track);

    if (target === null) {
      return { kit: false, similar: [], sameRole: [] };
    }

    const from = anchor ?? target.sound;
    const current = SoundPresetCatalog.resolveWithContent(from, target.role, content).preset;
    const kit = current.drumMap !== undefined || target.role === "drums";
    const played = SoundSwapModel.playedRange(performed, track);
    const shown = new Set([from, target.sound]);
    const candidates = SoundPresetCatalog.search("", content).filter((preset) => !shown.has(preset.id) && SoundSwapModel.fits(preset, target.role, kit));
    const scored = candidates.map((preset) => ({ preset, score: SoundSwapModel.similarity(current, preset) }));

    const similar = scored
      .filter((entry) => entry.score > 0)
      .sort((left, right) => right.score - left.score || SoundPresetCatalog.tierRank(left.preset) - SoundPresetCatalog.tierRank(right.preset))
      .slice(0, SOUND_SWAP.similarLimit)
      .map((entry) => entry.preset);

    const sameRole = candidates
      .filter((preset) => !similar.includes(preset))
      .sort((left, right) => SoundPresetCatalog.tierRank(left) - SoundPresetCatalog.tierRank(right) || left.id.localeCompare(right.id));

    return {
      kit,
      similar: similar.map((preset) => SoundSwapModel.option(preset, played, content)),
      sameRole: sameRole.map((preset) => SoundSwapModel.option(preset, played, content)),
    };
  }

  static describe(score: Score, track: string, content: ContentLookup): Pick<SoundSwapOption, "name" | "source" | "pack" | "family"> | null
  {
    const target = SoundSwapModel.target(score, track);

    if (target === null) {
      return null;
    }

    const preset = SoundPresetCatalog.resolveWithContent(target.sound, target.role, content).preset;

    if (preset.id !== target.sound) {
      return { name: target.sound.split("/").pop() ?? target.sound, source: "synth", pack: null, family: SoundSwapModel.familyOf(target.sound) };
    }

    return { name: SoundSwapModel.nameOf(preset), source: SoundSwapModel.sourceOf(preset), ...SoundSwapModel.origin(preset, content) };
  }

  static commands(score: Score, track: string, sound: string): readonly ScoreCommand[]
  {
    const layer = score.layers.find((candidate) => candidate.name === track);

    if (layer !== undefined) {
      return [{ kind: "setLayer", name: layer.name, parent: layer.parent, level: layer.level, sound }];
    }

    return [{ kind: "setTrack", track, sound }];
  }

  static target(score: Score, track: string): SoundSwapTarget | null
  {
    const own = score.tracks.find((candidate) => candidate.name === track);

    if (own !== undefined) {
      return { role: own.role, sound: own.sound };
    }

    const layer = score.layers.find((candidate) => candidate.name === track);
    const parent = score.tracks.find((candidate) => candidate.name === layer?.parent);

    if (layer === undefined || parent === undefined) {
      return null;
    }

    return { role: parent.role, sound: layer.sound ?? parent.sound };
  }

  private static fits(preset: SoundPreset, role: string, kit: boolean): boolean
  {
    if (kit) {
      return preset.drumMap !== undefined;
    }

    return preset.drumMap === undefined && preset.roles.includes(role);
  }

  private static similarity(current: SoundPreset, candidate: SoundPreset): number
  {
    const family = SoundSwapModel.family(current);
    const descriptive = (tag: string): boolean => !SOUND_SWAP.genericTags.has(tag);
    const own = new Set(current.tags.filter(descriptive));
    const shared = candidate.tags.filter((tag) => descriptive(tag) && own.has(tag)).length;

    if (family === null) {
      return SoundSwapModel.family(candidate) === null ? shared : 0;
    }

    return SoundSwapModel.family(candidate) === family ? SOUND_SWAP.families.length + shared : 0;
  }

  private static family(preset: SoundPreset): string | null
  {
    const words = new Set([...preset.tags, ...preset.id.split(/[/-]/u)]);

    return SOUND_SWAP.families.find((family) => family.words.some((word) => words.has(word)))?.id ?? null;
  }

  static optionOf(preset: SoundPreset, content: ContentLookup): SoundSwapOption
  {
    return SoundSwapModel.option(preset, null, content);
  }

  private static option(preset: SoundPreset, played: readonly [number, number] | null, content: ContentLookup): SoundSwapOption
  {
    const range = preset.playableRange ?? null;
    const outside = played !== null && range !== null && (played[0] < range[0] || played[1] > range[1]);

    return { id: preset.id, name: SoundSwapModel.nameOf(preset), source: SoundSwapModel.sourceOf(preset), ...SoundSwapModel.origin(preset, content), outOfRange: outside ? range : null };
  }

  private static origin(preset: SoundPreset, content: ContentLookup): Pick<SoundSwapOption, "pack" | "family">
  {
    const instrument = InstalledSoundId.instrumentId(preset.id);
    const pack = instrument === null ? null : (content.instrument(instrument)?.pack.name ?? null);

    return { pack, family: SoundSwapModel.familyOf(preset.id) };
  }

  private static familyOf(sound: string): string
  {
    return sound.split("/")[0] ?? sound;
  }

  static nameOf(preset: SoundPreset): string
  {
    if (preset.requires !== undefined) {
      const named = preset.description.split(": ")[0];

      if (named !== undefined && named !== "" && named !== preset.description) {
        return named;
      }
    }

    const last = preset.id.split("/").pop() ?? preset.id;
    const words = last.replace(/-/gu, " ");

    return words.charAt(0).toUpperCase() + words.slice(1);
  }

  static sourceOf(preset: SoundPreset): SoundSwapSource
  {
    const sources: readonly SoundSwapSource[] = ["recorded", "modelled", "gm", "synth", "gm"];

    return sources[SoundPresetCatalog.tierRank(preset)] ?? "synth";
  }

  private static playedRange(performed: PerformedScore | null, track: string): readonly [number, number] | null
  {
    let low = Number.POSITIVE_INFINITY;
    let high = Number.NEGATIVE_INFINITY;

    for (const event of performed?.events ?? []) {
      if (event.kind !== "note" || event.source.track !== track) {
        continue;
      }

      low = Math.min(low, event.midi);
      high = Math.max(high, event.midi);
    }

    return Number.isFinite(low) ? [low, high] : null;
  }
}
