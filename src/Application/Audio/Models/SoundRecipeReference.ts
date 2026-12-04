import type { Score } from "@/Domain/Music/Score/Types/ScoreAst";

import { SfxVariantReferenceParser } from "./SfxVariantReferenceParser";

export function resolveSoundRecipe(sound: string | null, score: Score, sounds: ReadonlyMap<string, string>): { name: string; text: string } | null
{
  if (sound === null) {
    return null;
  }

  if (sound.startsWith("patch/")) {
    const name = sound.slice("patch/".length);
    const patch = score.patches.find((entry) => entry.name === name);

    return patch === undefined ? null : { name, text: patch.text };
  }

  if (sound.startsWith("sfx/")) {
    const raw = sound.slice("sfx/".length);
    const variant = SfxVariantReferenceParser.parse(raw);
    const name = variant?.name ?? raw;
    const base = sounds.get(name);

    if (base === undefined) {
      return null;
    }

    if (variant === null) {
      return { name, text: base };
    }

    const text = SfxVariantReferenceParser.variantText(base, variant.seed, variant.index);

    return text === null ? null : { name, text };
  }

  return null;
}
