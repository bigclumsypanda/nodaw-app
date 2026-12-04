import { SFX_RECIPES } from "@/Application/Audio/Config/SfxRecipesData";
import { SfxLibraryRecipe } from "@/Application/Audio/Models/SfxLibraryRecipe";
import { SfxVariantReferenceParser } from "@/Application/Audio/Models/SfxVariantReferenceParser";

import type { SfxLibraryOneShot } from "../Types/SfxLibraryOneShot";
import type { SfxRecipeResolution } from "../Types/SfxRecipeResolution";

export class SfxRecipeResolver
{
  static resolve(reference: string, sounds: ReadonlyMap<string, string>): SfxRecipeResolution
  {
    if (SfxLibraryRecipe.isLibrarySound(reference)) {
      return SfxRecipeResolver.library(reference);
    }

    const trimmed = reference.trim().replace(/^sfx\//u, "");
    const variant = SfxVariantReferenceParser.parse(trimmed);
    const name = variant?.name ?? trimmed;

    if (name === "") {
      return { ok: false, error: "sound reference is empty; pass `sfx/<id>` or a project sound name" };
    }

    const project = sounds.get(name);
    const builtin = SFX_RECIPES.find((recipe) => recipe.id === name);
    const base = project ?? builtin?.text;

    if (base === undefined) {
      return { ok: false, error: SfxRecipeResolver.unknown(reference, sounds) };
    }

    const source = project === undefined ? "builtin" : "project";

    if (variant === null) {
      return { ok: true, name, text: base, source, variant: null };
    }

    const text = SfxVariantReferenceParser.variantText(base, variant.seed, variant.index);

    if (text === null) {
      return { ok: false, error: `Variant ${variant.index} of \`sfx/${name}\` at seed ${variant.seed} does not resolve; regenerate the set with make_sfx.` };
    }

    return { ok: true, name, text, source, variant };
  }

  private static library(reference: string): SfxRecipeResolution
  {
    const variant = SfxVariantReferenceParser.parse(reference.trim());
    const sound = variant?.name ?? reference.trim();
    const name = sound.replace(/^sfx\/lib\//u, "lib-").replaceAll("/", "-");
    const base = SfxLibraryRecipe.text(sound);

    if (variant === null) {
      return { ok: true, name, text: base, source: "library", variant: null };
    }

    const text = SfxVariantReferenceParser.variantText(base, variant.seed, variant.index);

    return text === null ? { ok: false, error: `Variant ${variant.index} of \`${sound}\` at seed ${variant.seed} does not resolve.` } : { ok: true, name, text, source: "library", variant };
  }

  static resolveDescription(description: string, sounds: ReadonlyMap<string, string>, library: readonly SfxLibraryOneShot[] = []): SfxRecipeResolution
  {
    const tokens = description.trim().toLowerCase().split(/[^a-z0-9]+/u).filter((token) => token.length >= 3);

    if (tokens.length === 0) {
      return { ok: false, error: "description must hold at least one word of three or more letters" };
    }

    const candidates = [
      ...SFX_RECIPES.map((recipe) => ({
        id: recipe.id,
        text: recipe.text,
        source: "builtin" as const,
        haystack: `${recipe.id} ${recipe.tags.join(" ")} ${recipe.description}`.toLowerCase(),
      })),
      ...[...sounds].map(([name, text]) => ({
        id: name,
        text,
        source: "project" as const,
        haystack: `${name} ${text}`.toLowerCase(),
      })),
      ...library.map((sound) => ({ id: sound.id, text: "", source: "library" as const, haystack: `${sound.id} ${sound.tags.join(" ")} ${sound.description}`.toLowerCase() })),
    ];

    let best: { readonly id: string; readonly text: string; readonly source: "builtin" | "project" | "library"; readonly score: number } | null = null;

    for (const candidate of candidates) {
      const score = tokens.filter((token) => candidate.haystack.includes(token)).length;

      if (score > 0 && (best === null || score > best.score)) {
        best = { id: candidate.id, text: candidate.text, source: candidate.source, score };
      }
    }

    if (best === null) {
      return {
        ok: false,
        error: `No sound matches "${description}" among the built-ins (${
          SFX_RECIPES.map((recipe) => `sfx/${recipe.id}`).join(", ")
        }), the project's sounds and ${library.length} library one-shots: try other words (find_sounds role=fx lists the one-shots), or write a recipe.`,
      };
    }

    return best.source === "library" ? SfxRecipeResolver.library(best.id) : { ok: true, name: best.id, text: best.text, source: best.source, variant: null };
  }

  private static unknown(reference: string, sounds: ReadonlyMap<string, string>): string
  {
    const query = reference.trim().replace(/^sfx\//u, "").toLowerCase();
    const candidates = [...sounds.keys(), ...SFX_RECIPES.map((recipe) => recipe.id)];

    const close = candidates
      .filter((candidate) => candidate.toLowerCase().includes(query) || query.includes(candidate.toLowerCase()))
      .slice(0, 5);

    return `Unknown sound \`${reference}\`; call find_sounds.${close.length === 0 ? "" : ` Close matches: ${close.map((candidate) => `sfx/${candidate}`).join(", ")}.`}`;
  }
}
