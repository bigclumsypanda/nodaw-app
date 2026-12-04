import { SOUND_ASSET_REFERENCE } from "@/Application/Projects/Config/ProjectAssetConfig";

import type { SoundEffect } from "../Interfaces/SoundEffect";
import type { SoundEffectAssets } from "../Interfaces/SoundEffectAssets";
import type { SoundEffectClip } from "../Interfaces/SoundEffectClip";
import type { SoundEffectSource } from "../Types/SoundEffectSource";
import type { SoundEffectLibrary } from "./SoundEffectLibrary";

export class SoundEffectProjectCopy
{
  static async into(effect: SoundEffect, assets: SoundEffectAssets, library: Pick<SoundEffectLibrary, "sample">): Promise<boolean>
  {
    const { source } = effect;

    if (source.kind === "recipe") {
      SoundEffectProjectCopy.write(assets, effect.name, source.recipe);

      return true;
    }

    const epoch = assets.epoch;

    for (const clip of source.clips) {
      const held = assets.registeredSamples().has(clip.sample);

      if (!held && !await assets.addGeneratedSample(clip.sample, await library.sample(clip.sample), epoch)) {
        return false;
      }

      SoundEffectProjectCopy.write(assets, clip.name, clip.text);
    }

    return true;
  }

  static recipe(input: { readonly name: string; readonly description: string; readonly recipe: string; readonly seed: number; readonly count: number }): SoundEffect
  {
    const source: SoundEffectSource = { kind: "recipe", recipe: input.recipe, seed: input.seed, count: input.count };

    return { name: input.name, description: input.description, source, createdAt: new Date().toISOString() };
  }

  static generated(
    input: { readonly name: string; readonly description: string; readonly sounds: readonly string[] },
    assets: Pick<SoundEffectAssets, "soundTexts" | "sample">,
  ): { readonly effect: SoundEffect; readonly samples: ReadonlyMap<string, Uint8Array> } | null
  {
    const clips: SoundEffectClip[] = [];
    const samples = new Map<string, Uint8Array>();

    for (const name of input.sounds) {
      const text = assets.soundTexts().get(name);
      const sample = text === undefined ? undefined : [...text.matchAll(SOUND_ASSET_REFERENCE)][0]?.[1];
      const bytes = sample === undefined ? undefined : assets.sample(sample);

      if (text === undefined || sample === undefined || bytes === undefined) {
        return null;
      }

      clips.push({ name, text, sample });
      samples.set(sample, bytes);
    }

    const effect: SoundEffect = { name: input.name, description: input.description, source: { kind: "generated", clips }, createdAt: new Date().toISOString() };

    return clips.length === 0 ? null : { effect, samples };
  }

  private static write(assets: Pick<SoundEffectAssets, "soundTexts" | "setSound">, name: string, text: string): void
  {
    if (assets.soundTexts().get(name) !== text) {
      assets.setSound(name, text);
    }
  }
}
