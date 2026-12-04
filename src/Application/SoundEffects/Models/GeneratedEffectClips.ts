import { GeneratedSoundRecipe } from "@/Application/Audio/Models/GeneratedSoundRecipe";
import type { GeneratedSounds } from "@/Application/Ports/Interfaces/SoundGenerationPort";
import { Base64Bytes } from "@/Shared/Lib/Models/Base64Bytes";
import { Sha256Hex } from "@/Shared/Lib/Models/Sha256Hex";

export class GeneratedEffectClips
{
  static async of(
    effect: { readonly name: string; readonly prompt: string; readonly seconds: number },
    generated: GeneratedSounds,
  ): Promise<{ readonly name: string; readonly text: string; readonly asset: string; readonly bytes: Uint8Array }[]>
  {
    const clips: { name: string; text: string; asset: string; bytes: Uint8Array }[] = [];

    for (const [index, clip] of generated.clips.entries()) {
      const name = `${effect.name}-${index + 1}`;
      const bytes = Base64Bytes.decode(clip.wavBase64);
      const asset = GeneratedSoundRecipe.assetName(name, await Sha256Hex.of(bytes));
      const info = { model: generated.model.modelId, version: generated.model.modelVersion, seed: clip.seed, seconds: effect.seconds, prompt: effect.prompt };

      clips.push({ name, text: GeneratedSoundRecipe.text(info, asset, clip.onsetSeconds), asset, bytes });
    }

    return clips;
  }
}
