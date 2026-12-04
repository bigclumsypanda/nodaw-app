import type { SoundEffect } from "@/Application/SoundEffects/Interfaces/SoundEffect";
import { SoundEffectProjectCopy } from "@/Application/SoundEffects/Models/SoundEffectProjectCopy";

import type { MusicToolContext } from "./MusicToolContext";

export class AgentSoundEffects
{
  static async keepRecipes(
    context: MusicToolContext,
    effects: readonly { readonly name: string; readonly description: string; readonly recipe: string; readonly seed: number; readonly count: number }[],
  ): Promise<void>
  {
    for (const effect of effects) {
      await AgentSoundEffects.keep(context, SoundEffectProjectCopy.recipe(effect), new Map());
    }
  }

  static async keepGenerated(context: MusicToolContext, sets: readonly { readonly name: string; readonly description: string; readonly sounds: readonly string[] }[]): Promise<void>
  {
    for (const set of sets) {
      const made = SoundEffectProjectCopy.generated(set, context.soundEffectAssets());

      if (made !== null) {
        await AgentSoundEffects.keep(context, made.effect, made.samples);
      }
    }
  }

  static async place(context: MusicToolContext, reference: string): Promise<boolean>
  {
    const name = reference.replace(/^sfx\//u, "").replace(/@\d+:\d+$/u, "");

    if (context.soundTexts().has(name)) {
      return true;
    }

    const library = context.soundEffects;
    const effect = library?.list().find((entry) => entry.name === name || (entry.source.kind === "generated" && entry.source.clips.some((clip) => clip.name === name)));

    if (library === undefined || effect === undefined) {
      return false;
    }

    return SoundEffectProjectCopy.into(effect, context.soundEffectAssets(), library);
  }

  static async placeAll(context: MusicToolContext, presets: readonly unknown[]): Promise<void>
  {
    for (const preset of presets) {
      if (typeof preset === "string" && preset.startsWith("sfx/")) {
        await AgentSoundEffects.place(context, preset).catch(() => false);
      }
    }
  }

  private static async keep(context: MusicToolContext, effect: SoundEffect, samples: ReadonlyMap<string, Uint8Array>): Promise<void>
  {
    await context.soundEffects?.save(effect, samples).catch((error: unknown) => console.warn(`[nodaw] sound effect ${effect.name} was not kept in the library`, error));
  }
}
