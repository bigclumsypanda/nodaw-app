import { SOUND_SEARCH_COMPOUNDS, SOUND_SEARCH_ELECTRONIC, SOUND_SEARCH_NOUNS, SOUND_SEARCH_ROLES, SOUND_SEARCH_SFX, SOUND_SEARCH_VARIANTS } from "../Config/SoundSearchConfig";
import type { SoundRequest } from "../Interfaces/SoundRequest";

export class SoundRequestReader
{
  static read(query: string, role: string | null = null): SoundRequest
  {
    const tokens = SoundRequestReader.compounded(SoundRequestReader.tokens(query));
    const roles = new Set(tokens.map((token) => SOUND_SEARCH_ROLES[token]).filter((named): named is string => named !== undefined));

    if (role !== null) {
      roles.add(role);
    }

    return {
      text: query.trim(),
      tokens,
      nouns: tokens.map(SoundRequestReader.singular).filter((token) => SOUND_SEARCH_NOUNS.has(token)),
      variants: tokens.filter((token) => SOUND_SEARCH_VARIANTS.has(token)),
      roles,
      electronic: tokens.some((token) => SOUND_SEARCH_ELECTRONIC.has(token)),
      effects: roles.has("fx") || tokens.some((token) => SOUND_SEARCH_SFX.has(token)),
    };
  }

  static tokens(text: string): string[]
  {
    return text.toLowerCase().replace(/[-/]/gu, " ").split(/[^a-z0-9]+/u).filter((token) => token.length >= 2);
  }

  static compounded(words: readonly string[]): string[]
  {
    const joined: string[] = [];

    for (let index = 0; index < words.length; index += 1) {
      const pair = `${SoundRequestReader.singular(words[index] ?? "")} ${SoundRequestReader.singular(words[index + 1] ?? "")}`;
      const compound = SOUND_SEARCH_COMPOUNDS[pair];

      if (compound !== undefined) {
        joined.push(compound);
        index += 1;
        continue;
      }

      joined.push(words[index] ?? "");
    }

    return joined;
  }

  static singular(this: void, word: string): string
  {
    if (word === "celli") {
      return "cello";
    }

    if (word.endsWith("ies")) {
      return `${word.slice(0, -3)}y`;
    }

    if (word.endsWith("sses")) {
      return word.slice(0, -2);
    }

    return word.length > 3 && word.endsWith("s") && !word.endsWith("ss") ? word.slice(0, -1) : word;
  }
}
