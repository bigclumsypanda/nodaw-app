import { DxRecipeParser } from "@/Application/Audio/Models/DxRecipeParser";
import { GeneratedSoundLine } from "@/Application/Audio/Models/GeneratedSoundLine";
import { PatchTextParser } from "@/Application/Audio/Models/PatchTextParser";

import { SOUND_EFFECT_DEFAULT_SEED, SOUND_EFFECT_DEFAULT_VARIANTS, SOUND_EFFECT_RECIPE_WORDS } from "../Config/SoundEffectConfig";
import type { SoundEffect } from "../Interfaces/SoundEffect";
import type { SoundEffectAssets } from "../Interfaces/SoundEffectAssets";
import { SoundEffectProjectCopy } from "./SoundEffectProjectCopy";

export class ProjectSoundEffects
{
  private static readonly CLIP_NAME = /^(.+)-(\d+)$/u;

  static of(assets: Pick<SoundEffectAssets, "soundTexts" | "sample">): readonly SoundEffect[]
  {
    const generated = new Map<string, { prompt: string; sounds: { name: string; index: number }[] }>();
    const effects: SoundEffect[] = [];

    for (const [name, text] of assets.soundTexts()) {
      const info = GeneratedSoundLine.read(text);
      const clip = ProjectSoundEffects.CLIP_NAME.exec(name);

      if (info !== null && clip !== null) {
        const stem = clip[1] ?? name;
        const group = generated.get(stem) ?? { prompt: info.prompt, sounds: [] };

        group.sounds.push({ name, index: Number(clip[2]) });
        generated.set(stem, group);
        continue;
      }

      if (ProjectSoundEffects.isEffectRecipe(text)) {
        const count = ProjectSoundEffects.varies(text) ? SOUND_EFFECT_DEFAULT_VARIANTS : 1;

        effects.push(SoundEffectProjectCopy.recipe({ name, description: "", recipe: text, seed: SOUND_EFFECT_DEFAULT_SEED, count }));
      }
    }

    for (const [stem, group] of generated) {
      const sounds = group.sounds.sort((left, right) => left.index - right.index).map((sound) => sound.name);
      const made = SoundEffectProjectCopy.generated({ name: stem, description: group.prompt, sounds }, assets);

      if (made !== null) {
        effects.push(made.effect);
      }
    }

    return effects.sort((left, right) => left.name.localeCompare(right.name));
  }

  static missing(assets: Pick<SoundEffectAssets, "soundTexts" | "sample">, library: readonly SoundEffect[]): readonly SoundEffect[]
  {
    const held = new Set(library.map((effect) => effect.name));

    return ProjectSoundEffects.of(assets).filter((effect) => !held.has(effect.name));
  }

  private static isEffectRecipe(text: string): boolean
  {
    if (DxRecipeParser.isRecipe(text)) {
      return false;
    }

    const words = new Set(text.split(/[\s|]+/u));

    return SOUND_EFFECT_RECIPE_WORDS.some((word) => words.has(word)) || ProjectSoundEffects.varies(text);
  }

  private static varies(text: string): boolean
  {
    const parsed = PatchTextParser.parse(text);

    return parsed.ok && parsed.varies.length > 0;
  }
}
