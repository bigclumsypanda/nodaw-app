import { SOUND_CHOICE_GROUPS, SOUND_CHOICE_QUOTA_PAGE, SOUND_CHOICE_QUOTAS, SOUND_VARIANT_SUFFIX } from "../Config/FindSoundsConfig";
import type { RankedSoundCandidate } from "../Interfaces/RankedSoundCandidate";
import type { RankedSoundChoice } from "../Interfaces/RankedSoundChoice";
import type { SoundChoicePage } from "../Interfaces/SoundChoicePage";
import type { SoundChoiceGroup } from "../Types/SoundChoiceGroup";

export class SoundChoicePager
{
  static page(ranked: readonly RankedSoundCandidate[], request: { readonly limit: number; readonly page: number; readonly diverse: boolean }): SoundChoicePage
  {
    const distinct = SoundChoicePager.fold(ranked);
    let remaining: RankedSoundChoice[] = distinct.map((candidate, order) => ({ candidate, order }));
    let shown: RankedSoundChoice[] = [];

    for (let page = 1; page <= request.page; page += 1) {
      if (remaining.length === 0) {
        shown = [];
        break;
      }

      shown = SoundChoicePager.select(remaining, request);

      const taken = new Set(shown.map((entry) => entry.order));

      remaining = remaining.filter((entry) => !taken.has(entry.order));
    }

    return {
      candidates: shown.map((entry) => entry.candidate),
      total: distinct.length,
      tiers: SoundChoicePager.tiers(distinct),
      folded: ranked.length - distinct.length,
      page: request.page,
      pages: Math.ceil(distinct.length / request.limit),
    };
  }

  private static fold(ranked: readonly RankedSoundCandidate[]): RankedSoundCandidate[]
  {
    const seen = new Set<string>();
    const distinct: RankedSoundCandidate[] = [];

    for (const candidate of ranked) {
      const key = SoundChoicePager.variantKey(candidate);

      if (key !== null && seen.has(key)) {
        continue;
      }

      if (key !== null) {
        seen.add(key);
      }

      distinct.push(candidate);
    }

    return distinct;
  }

  private static variantKey(candidate: RankedSoundCandidate): string | null
  {
    const entry = candidate.entry;

    if (candidate.tier === "prepared" || entry.source !== "plugin" || entry.character === undefined) {
      return null;
    }

    const cut = entry.id.lastIndexOf("/");
    const name = entry.id.slice(cut + 1);
    const stem = name.replace(SOUND_VARIANT_SUFFIX, "");

    if (stem === name || stem === "") {
      return null;
    }

    return `${entry.id.slice(0, cut)}|${stem}|${entry.character.join(",")}`;
  }

  private static select(remaining: readonly RankedSoundChoice[], request: { readonly limit: number; readonly diverse: boolean }): RankedSoundChoice[]
  {
    if (!request.diverse) {
      return remaining.slice(0, request.limit);
    }

    const picked = new Set<number>();
    const filled = new Map<SoundChoiceGroup, number>();

    for (const entry of remaining) {
      if (picked.size === request.limit) {
        break;
      }

      const group = SOUND_CHOICE_GROUPS[entry.candidate.tier];
      const count = filled.get(group) ?? 0;

      if (count < SoundChoicePager.quota(group, request.limit)) {
        picked.add(entry.order);
        filled.set(group, count + 1);
      }
    }

    for (const entry of remaining) {
      if (picked.size === request.limit) {
        break;
      }

      picked.add(entry.order);
    }

    return remaining.filter((entry) => picked.has(entry.order));
  }

  private static quota(group: SoundChoiceGroup, limit: number): number
  {
    return Math.max(1, Math.round((limit * SOUND_CHOICE_QUOTAS[group]) / SOUND_CHOICE_QUOTA_PAGE));
  }

  private static tiers(distinct: readonly RankedSoundCandidate[]): Map<string, number>
  {
    const counts = new Map<string, number>();

    for (const candidate of distinct) {
      counts.set(candidate.entry.tier, (counts.get(candidate.entry.tier) ?? 0) + 1);
    }

    return counts;
  }
}
