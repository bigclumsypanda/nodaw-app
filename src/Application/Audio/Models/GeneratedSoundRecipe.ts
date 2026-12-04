import { GENERATED_SAMPLE_LEVEL, GENERATED_SOUND_CHAIN } from "../Config/GeneratedSoundConfig";
import type { GeneratedSoundInfo } from "../Interfaces/GeneratedSoundInfo";
import { GeneratedSoundLine } from "./GeneratedSoundLine";

export class GeneratedSoundRecipe
{
  private static readonly BASE_SOURCE = /^sample\s+s\s+(?:\S+\s+)*asset=gen-[a-z0-9-]+\.wav\b/u;

  static text(info: GeneratedSoundInfo, asset: string, start: number): string
  {
    return [GeneratedSoundLine.format({ ...info, onset: start }), `sample s asset=${asset} level=${GENERATED_SAMPLE_LEVEL} tune=0 start=${start} keytrack=off`, GENERATED_SOUND_CHAIN].join("\n");
  }

  static replaceClip(recipe: string, info: GeneratedSoundInfo, clip: { readonly asset: string; readonly onset: number }): string | null
  {
    const parts = recipe.split(/(\||\n)/u);
    const base = parts.findIndex((part) => GeneratedSoundRecipe.BASE_SOURCE.test(part.trim()));
    const baseText = base === -1 ? undefined : parts[base];

    if (baseText === undefined) {
      return null;
    }

    const previousStart = Number(/\bstart=(\S+)/u.exec(baseText)?.[1] ?? "0");
    const trim = Math.max(0, previousStart - (GeneratedSoundLine.read(recipe)?.onset ?? 0));
    const start = Math.round((clip.onset + trim) * 1000) / 1000;
    const withClip = baseText.replace(/\basset=\S+/u, `asset=${clip.asset}`);
    const startText = /\bstart=\S+/u.test(withClip) ? withClip.replace(/\bstart=\S+/u, `start=${start}`) : `${withClip.trimEnd()} start=${start}`;

    return parts
      .map((part, index) => {
        if (index === base) {
          return startText;
        }

        return GeneratedSoundLine.isLine(part) ? GeneratedSoundLine.format(info) : part;
      })
      .join("");
  }

  static hasBase(recipe: string): boolean
  {
    return recipe.split(/[|\n]/u).some((part) => GeneratedSoundRecipe.BASE_SOURCE.test(part.trim()));
  }

  static assetName(sound: string, hash: string): string
  {
    const stem = sound.replace(/[^a-z0-9-]+/gu, "-").slice(0, 52);

    return `gen-${stem}-${hash.slice(0, 8)}.wav`;
  }
}
