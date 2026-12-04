import { SoundPresetCatalog } from "@/Application/Audio/Config/SoundPresets";
import type { SoundQualityTier } from "@/Application/Audio/Interfaces/SoundQualityTier";
import { SoundQualityRanks } from "@/Application/Audio/Models/SoundQualityRanks";
import { SoundRequestReader } from "@/Application/Audio/Models/SoundRequestReader";

import type { StyleCardTemplateTrack } from "../Interfaces/StyleCardTemplateTrack";
import type { MusicToolContext } from "./MusicToolContext";
import { SoundQualitySearch } from "./SoundQualitySearch";

export class TemplateSoundUpgrades
{
  private static readonly UPGRADES: ReadonlySet<SoundQualityTier> = new Set(["prepared", "pro-plugin", "good-plugin", "plugin", "recording", "user", "modelled"]);

  static find(context: MusicToolContext, tracks: readonly StyleCardTemplateTrack[]): { readonly track: string; readonly sound: string; readonly tier: string; readonly instead: string }[]
  {
    return tracks.flatMap((track) => {
      const suggested = SoundPresetCatalog.resolveWithContent(track.sound, track.role, context.contentLibrary()).preset;
      const text = `${(track.sound.split("/").at(-1) ?? "").replace(/-/gu, " ")} ${suggested.description}`;
      const request = SoundRequestReader.read(text, track.role);
      const suggestedRank = SoundQualityRanks.rank(SoundQualityRanks.ofPreset(suggested), request);
      const source = track.role === "drums" ? "sampled" : null;
      const best = SoundQualitySearch.search(context, { text, role: track.role, source, limit: 1 })[0];
      const worthIt = best !== undefined && TemplateSoundUpgrades.UPGRADES.has(best.tier) && best.id !== track.sound;

      if (best === undefined || !worthIt || SoundQualityRanks.rank(best.tier, request) >= suggestedRank) {
        return [];
      }

      return [{ track: track.id, sound: best.id, tier: best.entry.tier, instead: track.sound }];
    });
  }
}
