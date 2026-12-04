import type { RankedSound } from "../Interfaces/RankedSound";
import type { SearchableSound } from "../Interfaces/SearchableSound";
import type { SoundRequest } from "../Interfaces/SoundRequest";
import { SoundRequestReader } from "./SoundRequestReader";

export class SoundSearchRanker
{
  static rank<Sound extends SearchableSound>(query: string | SoundRequest, sounds: readonly Sound[], tierOf: (sound: Sound, request: SoundRequest) => number): Sound[]
  {
    const request = typeof query === "string" ? SoundRequestReader.read(query) : query;

    const ranked: RankedSound<Sound>[] = sounds
      .map((sound, order) => {
        const text = `${sound.id} ${sound.tags.join(" ")} ${sound.description}`;

        return {
          sound,
          order,
          exact: sound.id === request.text,
          nouns: SoundSearchRanker.nounHits(sound, request.nouns),
          variants: SoundSearchRanker.score(request.variants, text),
          role: sound.roles.some((role) => request.roles.has(role)),
          family: request.effects && (sound.id.startsWith("sfx/") || sound.roles.includes("fx")),
          sfxAside: !request.effects && sound.id.startsWith("sfx/"),
          score: SoundSearchRanker.score(request.tokens, text),
          tier: tierOf(sound, request),
        };
      })
      .filter((entry) => entry.score > 0);

    const byTierFirst = request.nouns.length > 0 || request.electronic;

    return ranked
      .sort((left, right) => {
        const first = Number(right.exact) - Number(left.exact) || right.nouns - left.nouns || right.variants - left.variants || Number(right.role) - Number(left.role)
          || Number(right.family) - Number(left.family)
          || Number(left.sfxAside) - Number(right.sfxAside);

        const rest = byTierFirst ? left.tier - right.tier || right.score - left.score : right.score - left.score || left.tier - right.tier;

        return first || rest || left.order - right.order;
      })
      .map((entry) => entry.sound);
  }

  private static score(tokens: readonly string[], text: string): number
  {
    const haystack = SoundRequestReader.compounded(SoundRequestReader.tokens(text)).join(" ");

    return tokens.filter((token) => haystack.includes(token) || haystack.includes(SoundRequestReader.singular(token))).length;
  }

  private static nounHits(sound: SearchableSound, nouns: readonly string[]): number
  {
    if (nouns.length === 0) {
      return 0;
    }

    const words = new Set([...SoundRequestReader.compounded(SoundRequestReader.tokens(sound.id)), ...sound.tags.map((tag) => tag.toLowerCase())].map(SoundRequestReader.singular));

    return nouns.filter((noun) => words.has(noun)).length;
  }
}
