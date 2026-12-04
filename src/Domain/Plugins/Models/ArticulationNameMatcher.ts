import { ARTICULATION_NAMES } from "@/Domain/Music/Expansion/Config/PlayingTechniques";

import { ARTICULATION_NAME_SYNONYMS } from "../Config/ArticulationNameSynonyms";

export class ArticulationNameMatcher
{
  static match(name: string, hint: string | null = null): string | null
  {
    for (const candidate of [name, hint]) {
      if (candidate === null) {
        continue;
      }

      const normalized = ArticulationNameMatcher.normalize(ArticulationNameMatcher.withoutKey(candidate));
      const named = normalized.replaceAll(" ", "-");

      if (ARTICULATION_NAMES.includes(named)) {
        return named;
      }

      const synonym = ARTICULATION_NAME_SYNONYMS[normalized];

      if (synonym !== undefined) {
        return synonym;
      }
    }

    return null;
  }

  private static withoutKey(name: string): string
  {
    return name
      .replace(/^\s*\(?[A-Ga-g](?:#|b|♯|♭)?-?\d\)?\s*[-:.)]?\s+/u, "")
      .replace(/\s*[-:(]?\s*[A-Ga-g](?:#|b|♯|♭)?-?\d\)?\s*$/u, "");
  }

  private static normalize(name: string): string
  {
    return name
      .replace(/\bM2\b/gu, "maj2")
      .replace(/\bm2\b/gu, "min2")
      .toLowerCase()
      .replace(/[^a-z0-9]+/gu, " ")
      .trim();
  }
}
