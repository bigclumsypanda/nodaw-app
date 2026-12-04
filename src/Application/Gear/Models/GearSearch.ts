import { SearchTextNormalizer } from "@/Shared/Lib/Models/SearchTextNormalizer";

import { GEAR_GAIN_WORDS, GEAR_TONE_WORDS } from "../Config/GearSearchConfig";
import type { GearItem } from "../Interfaces/GearItem";

export class GearSearch
{
  static search(items: readonly GearItem[], query: { readonly text: string; readonly kind: "amp" | "cab" | null; readonly limit: number }): GearItem[]
  {
    const words = GearSearch.words(query.text);

    return items
      .filter((item) => query.kind === null || item.kind === query.kind)
      .map((item) => ({ item, score: GearSearch.score(item, words) }))
      .filter((match) => match.score > 0)
      .sort((left, right) => right.score - left.score || left.item.id.localeCompare(right.item.id))
      .slice(0, query.limit)
      .map((match) => match.item);
  }

  static rank(items: readonly GearItem[], query: { readonly text: string; readonly kind: "amp" | "cab"; readonly limit: number }): { readonly items: GearItem[]; readonly partial: boolean }
  {
    const all = GearSearch.search(items, query);

    if (all.length > 0) {
      return { items: all, partial: false };
    }

    const words = GearSearch.words(query.text);

    const ranked = items
      .filter((item) => item.kind === query.kind)
      .map((item) => ({ item, score: words.reduce((sum, word) => sum + GearSearch.score(item, [word]), 0) }))
      .filter((match) => match.score > 0)
      .sort((left, right) => right.score - left.score || left.item.id.localeCompare(right.item.id))
      .slice(0, query.limit)
      .map((match) => match.item);

    return { items: ranked, partial: true };
  }

  static describe(item: GearItem): string
  {
    const facts = GearSearch.facts(item);

    return `${item.id} — ${item.name}${facts === "" ? "" : ` (${facts})`}`;
  }

  static facts(item: GearItem): string
  {
    const amp = item.amp;

    const facts = amp === undefined ? [`cabinet IR, ${item.cab?.channels === 2 ? "stereo" : "mono"}, ${Math.round(item.cab?.lengthMs ?? 0)} ms`] : [
      [amp.gearMake, amp.gearModel].filter((part) => part !== null).join(" "),
      amp.gearType,
      amp.toneType,
      amp.modeledBy === null ? null : `by ${amp.modeledBy}`,
      amp.architecture,
    ].filter((part): part is string => part !== null && part !== "");

    return facts.join(", ");
  }

  private static words(text: string): string[]
  {
    return SearchTextNormalizer.normalize(text).split(/[^\p{L}\p{N}]+/u).filter((word) => word.length > 0);
  }

  private static tone(item: GearItem): string | null
  {
    const amp = item.amp;

    if (amp === undefined) {
      return null;
    }

    const words = [amp.toneType === null ? undefined : GEAR_TONE_WORDS[amp.toneType]];

    if (amp.gain !== null && amp.gain >= GEAR_GAIN_WORDS.high) {
      words.push(GEAR_TONE_WORDS["hi_gain"]);
    }

    if (amp.gain !== null && amp.gain <= GEAR_GAIN_WORDS.low) {
      words.push(GEAR_TONE_WORDS["clean"]);
    }

    return words.filter((part) => part !== undefined).join(" ");
  }

  private static score(item: GearItem, words: readonly string[]): number
  {
    const name = SearchTextNormalizer.normalize(`${item.name} ${item.id}`);
    const amp = item.amp;

    const rest = SearchTextNormalizer.normalize(
      [item.path.slice(item.folder.length), ...(item.tags ?? []), amp?.name, amp?.gearMake, amp?.gearModel, amp?.gearType, amp?.toneType, amp?.modeledBy, GearSearch.tone(item)].filter((part) =>
        part !== null && part !== undefined
      ).join(" "),
    );

    if (words.length === 0) {
      return 1;
    }

    let score = 0;

    for (const word of words) {
      if (name.includes(word)) {
        score += 2;
      } else if (rest.includes(word)) {
        score += 1;
      } else {
        return 0;
      }
    }

    return score;
  }
}
