import type { SoundGenerationPort } from "@/Application/Ports/Interfaces/SoundGenerationPort";
import type { ProjectAssetStore } from "@/Application/Projects/ProjectFiles/Models/ProjectAssetStore";
import { Base64Bytes } from "@/Shared/Lib/Models/Base64Bytes";
import { Sha256Hex } from "@/Shared/Lib/Models/Sha256Hex";

import { GeneratedSoundLine } from "./GeneratedSoundLine";
import { GeneratedSoundRecipe } from "./GeneratedSoundRecipe";

export class GeneratedSoundRegenerator
{
  static async regenerate(input: { readonly generation: SoundGenerationPort; readonly assets: ProjectAssetStore; readonly name: string; readonly recipe: string }): Promise<string>
  {
    const info = GeneratedSoundLine.read(input.recipe);

    if (info === null) {
      throw new Error(`sfx/${input.name} is not a generated sound`);
    }

    if (!GeneratedSoundRecipe.hasBase(input.recipe)) {
      throw new Error(`sfx/${input.name} has no \`sample s asset=gen-…\` base source to regenerate; edit the recipe or generate a new sound`);
    }

    const epoch = input.assets.epoch;
    const seed = GeneratedSoundRegenerator.nextSeed(info.seed, info.prompt, input.assets.soundTexts());
    const generated = await input.generation.generateSounds({ prompt: info.prompt, seconds: info.seconds, seeds: [seed] });
    const clip = generated.clips[0];

    if (clip === undefined) {
      throw new Error("the model returned no clip");
    }

    const bytes = Base64Bytes.decode(clip.wavBase64);
    const asset = GeneratedSoundRecipe.assetName(input.name, await Sha256Hex.of(bytes));

    const recipe = GeneratedSoundRecipe.replaceClip(input.recipe, { ...info, seed: clip.seed, onset: clip.onsetSeconds, model: generated.model.modelId, version: generated.model.modelVersion }, {
      asset,
      onset: clip.onsetSeconds,
    });

    if (recipe === null) {
      throw new Error(`sfx/${input.name} has no \`sample s asset=gen-…\` base source to regenerate; edit the recipe or generate a new sound`);
    }

    const unchanged = input.assets.epoch === epoch && input.assets.soundTexts().get(input.name) === input.recipe;
    const registered = unchanged && await input.assets.addGeneratedSample(asset, bytes, epoch);
    // Registration crosses the native bridge; edits can arrive while it is pending.
    const stillUnchanged = input.assets.epoch === epoch && input.assets.soundTexts().get(input.name) === input.recipe;

    if (!registered || !stillUnchanged) {
      throw new Error(`sfx/${input.name} changed while it was regenerating; nothing was replaced`);
    }

    input.assets.setSound(input.name, recipe);

    return recipe;
  }

  private static nextSeed(seed: number, prompt: string, sounds: ReadonlyMap<string, string>): number
  {
    const taken = new Set([...sounds.values()].map((recipe) => GeneratedSoundLine.read(recipe)).filter((info) => info?.prompt === prompt).map((info) => info?.seed));
    let next = seed + 1;

    while (taken.has(next)) {
      next += 1;
    }

    return next;
  }
}
