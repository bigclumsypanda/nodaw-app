import { SOUND_SEARCH_NOUNS } from "@/Application/Audio/Config/SoundSearchConfig";
import { SoundRequestReader } from "@/Application/Audio/Models/SoundRequestReader";

import { INSTRUMENT_KIND_NOUNS, SPECIALISED_PLUGIN_KINDS } from "../Config/InstrumentKindsConfig";
import type { PluginQualityProfile } from "../Interfaces/PluginQualityProfile";

export class PluginKindNouns
{
  static of(profile: PluginQualityProfile, ownWords: string): readonly string[]
  {
    const kinds = profile.kinds;

    if (kinds.length === 0 || kinds.length > SPECIALISED_PLUGIN_KINDS) {
      return [];
    }

    const named = SoundRequestReader.tokens(ownWords).map(SoundRequestReader.singular).some((word) => SOUND_SEARCH_NOUNS.has(word));

    if (named) {
      return [];
    }

    const [first, ...rest] = kinds.map((kind) => INSTRUMENT_KIND_NOUNS[kind]).filter((nouns): nouns is readonly string[] => nouns !== undefined);

    return (first ?? []).filter((noun) => rest.every((nouns) => nouns.includes(noun)));
  }
}
