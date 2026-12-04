import type { SfxVariantReference } from "../Types/SfxVariantReference";
import { PatchTextParser } from "./PatchTextParser";
import { SfxVariationGenerator } from "./SfxVariationGenerator";

export class SfxVariantReferenceParser
{
  static parse(reference: string): SfxVariantReference | null
  {
    const match = /^(.*)@(\d+):(\d+)$/u.exec(reference.trim());

    if (match === null) {
      return null;
    }

    const name = (match[1] ?? "").trim();
    const seed = Number.parseInt(match[2] ?? "", 10);
    const index = Number.parseInt(match[3] ?? "", 10);

    if (name === "" || !Number.isSafeInteger(seed) || seed < 0) {
      return null;
    }

    if (!Number.isSafeInteger(index) || index < 1 || index > SfxVariationGenerator.MAX_VARIANTS) {
      return null;
    }

    return { name, seed, index };
  }

  static format(name: string, seed: number, index: number): string
  {
    return `${name}@${seed}:${index}`;
  }

  static variantText(recipe: string, seed: number, index: number): string | null
  {
    const parsed = PatchTextParser.parse(recipe);

    if (!parsed.ok) {
      return null;
    }

    const variants = SfxVariationGenerator.generate({ nodes: parsed.nodes, macros: parsed.macros, varies: parsed.varies, glideS: 0 }, seed, index);
    const variant = variants[index - 1];

    if (variant === undefined) {
      return null;
    }

    return SfxVariationGenerator.toText({ nodes: variant.nodes, macros: variant.macros, varies: [], glideS: 0 });
  }
}
