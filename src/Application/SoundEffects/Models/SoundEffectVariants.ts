import type { SoundEffect } from "../Interfaces/SoundEffect";

export class SoundEffectVariants
{
  static references(effect: SoundEffect): readonly string[]
  {
    const { source } = effect;

    if (source.kind === "generated") {
      return source.clips.map((clip) => `sfx/${clip.name}`);
    }

    return Array.from({ length: source.count }, (_, index) => `sfx/${effect.name}@${source.seed}:${index + 1}`);
  }

  static soundNames(effect: SoundEffect): readonly string[]
  {
    return effect.source.kind === "generated" ? effect.source.clips.map((clip) => clip.name) : [effect.name];
  }
}
