import type { PluginQualityProfile } from "../Interfaces/PluginQualityProfile";
import type { InstrumentKind } from "../Types/InstrumentKind";
import type { PluginSoundQualityTier } from "../Types/PluginSoundQualityTier";
import { PluginKindFit } from "./PluginKindFit";

export class PluginSoundTier
{
  private static readonly RATED = { pro: "pro-plugin", good: "good-plugin", basic: "basic-plugin" } as const satisfies Record<NonNullable<PluginQualityProfile["rating"]>, PluginSoundQualityTier>;

  static of(
    sound: { readonly profile: PluginQualityProfile; readonly finished: boolean; readonly prepared: boolean; readonly effect: boolean },
    request: { readonly kinds: ReadonlySet<InstrumentKind>; readonly effects: boolean },
  ): PluginSoundQualityTier
  {
    if (sound.prepared) {
      return "prepared";
    }

    if (sound.effect && !request.effects) {
      return "effect";
    }

    if (!sound.finished) {
      return "unfinished";
    }

    if (sound.profile.rating !== null) {
      return PluginSoundTier.RATED[sound.profile.rating];
    }

    return PluginSoundTier.plays(sound.profile, request.kinds) ? "plugin" : "other-plugin";
  }

  private static plays(profile: PluginQualityProfile, requested: ReadonlySet<InstrumentKind>): boolean
  {
    if (profile.container || !profile.presetsAreFinished) {
      return false;
    }

    return profile.kinds.length === 0 || PluginKindFit.fits(profile.kinds, requested);
  }
}
