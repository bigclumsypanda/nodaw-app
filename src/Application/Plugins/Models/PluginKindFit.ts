import type { SoundRequest } from "@/Application/Audio/Interfaces/SoundRequest";

import { ELECTRIC_PIANO_WORDS, ELECTRONIC_INSTRUMENT_KINDS, INSTRUMENT_NOUN_KINDS, INSTRUMENT_ROLE_KINDS } from "../Config/InstrumentKindsConfig";
import type { PluginQualityProfile } from "../Interfaces/PluginQualityProfile";
import type { InstrumentKind } from "../Types/InstrumentKind";

export class PluginKindFit
{
  static requested(request: SoundRequest): ReadonlySet<InstrumentKind>
  {
    const electricPiano = request.tokens.some((token) => ELECTRIC_PIANO_WORDS.has(token));
    const named = request.nouns.flatMap((noun) => (noun === "piano" && electricPiano ? ["epiano" as const] : INSTRUMENT_NOUN_KINDS[noun] ?? []));
    const kinds = named.length > 0 ? named : [...request.roles].flatMap((role) => INSTRUMENT_ROLE_KINDS[role] ?? []);

    if (!request.electronic) {
      return new Set(kinds);
    }

    const electronic = kinds.filter((kind) => ELECTRONIC_INSTRUMENT_KINDS.has(kind));

    return new Set(electronic.length > 0 ? electronic : ELECTRONIC_INSTRUMENT_KINDS);
  }

  static roles(kinds: readonly InstrumentKind[]): string[]
  {
    return Object.entries(INSTRUMENT_ROLE_KINDS).filter(([, played]) => played.some((kind) => kinds.includes(kind))).map(([role]) => role);
  }

  static fits(kinds: readonly InstrumentKind[], requested: ReadonlySet<InstrumentKind>): boolean
  {
    return requested.size === 0 || kinds.some((kind) => requested.has(kind));
  }

  static allows(profile: Pick<PluginQualityProfile, "kinds" | "allowed">, requested: ReadonlySet<InstrumentKind>): boolean
  {
    if (requested.size === 0) {
      return true;
    }

    const played = profile.kinds.filter((kind) => requested.has(kind));
    const asked = played.length > 0 ? played : [...requested];

    return asked.some((kind) => profile.allowed.includes(kind));
  }
}
