import { SFX_RECIPES } from "@/Application/Audio/Config/SfxRecipesData";
import { SfxLibraryRecipe } from "@/Application/Audio/Models/SfxLibraryRecipe";
import type { ContentLookup } from "@/Application/Content/Interfaces/ContentLookup";
import { InstalledSoundId } from "@/Application/Content/Models/InstalledSoundId";
import { SOUND_EFFECT_DEFAULT_SEED, SOUND_EFFECT_DEFAULT_VARIANTS } from "@/Application/SoundEffects/Config/SoundEffectConfig";
import type { SoundEffect } from "@/Application/SoundEffects/Interfaces/SoundEffect";

import type { SoundEffectView } from "../Types/SoundEffectView";

export class SoundEffectViews
{
  static mine(library: readonly SoundEffect[], projectOnly: readonly SoundEffect[]): readonly SoundEffectView[]
  {
    return [
      ...library.map((effect) => ({ effect, origin: "library" as const, label: SoundEffectViews.label(effect.name) })),
      ...projectOnly.map((effect) => ({ effect, origin: "project" as const, label: SoundEffectViews.label(effect.name) })),
    ];
  }

  static readyMade(content: ContentLookup): readonly SoundEffectView[]
  {
    const builtins = SFX_RECIPES.map((recipe) => ({
      effect: SoundEffectViews.recipe(recipe.id, recipe.description, recipe.text),
      origin: "builtin" as const,
      label: recipe.name,
    }));

    const packs = content.instruments().filter(({ instrument }) => instrument.category !== undefined).map(({ instrument }) => {
      const id = InstalledSoundId.of(instrument);

      return {
        effect: SoundEffectViews.recipe(id.replace(/^sfx\/lib\//u, "lib-").replaceAll("/", "-"), instrument.name, SfxLibraryRecipe.text(id)),
        origin: "pack" as const,
        label: instrument.name,
      };
    });

    return [...builtins, ...packs];
  }

  static matches(view: SoundEffectView, words: readonly string[]): boolean
  {
    const text = `${view.label} ${view.effect.name} ${view.effect.description}`.toLowerCase();

    return words.every((word) => text.includes(word));
  }

  static label(name: string): string
  {
    const spaced = name.replaceAll("-", " ").replaceAll("_", " ");

    return spaced.charAt(0).toUpperCase() + spaced.slice(1);
  }

  private static recipe(name: string, description: string, recipe: string): SoundEffect
  {
    return { name, description, source: { kind: "recipe", recipe, seed: SOUND_EFFECT_DEFAULT_SEED, count: SOUND_EFFECT_DEFAULT_VARIANTS }, createdAt: "" };
  }
}
