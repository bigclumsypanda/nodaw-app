import type { SoundGenerationPort } from "@/Application/Ports/Interfaces/SoundGenerationPort";

import { SOUND_EFFECT_DEFAULT_SEED, SOUND_EFFECT_GENERATE_CLIPS } from "../Config/SoundEffectConfig";
import type { SoundEffect } from "../Interfaces/SoundEffect";
import { GeneratedEffectClips } from "./GeneratedEffectClips";
import type { SoundEffectLibrary } from "./SoundEffectLibrary";
import { SoundEffectNames } from "./SoundEffectNames";

export class SoundEffectGenerator
{
  static async generate(input: {
    readonly port: SoundGenerationPort;
    readonly library: SoundEffectLibrary;
    readonly description: string;
    readonly seconds: number;
    readonly taken: ReadonlySet<string>;
  }): Promise<SoundEffect>
  {
    const description = input.description.trim();
    const name = SoundEffectNames.from(description, input.taken);
    const seeds = Array.from({ length: SOUND_EFFECT_GENERATE_CLIPS }, (_, index) => SOUND_EFFECT_DEFAULT_SEED + index);
    const generated = await input.port.generateSounds({ prompt: description, seconds: input.seconds, seeds });
    const clips = await GeneratedEffectClips.of({ name, prompt: description, seconds: input.seconds }, generated);

    const effect: SoundEffect = {
      name,
      description,
      source: { kind: "generated", clips: clips.map((clip) => ({ name: clip.name, text: clip.text, sample: clip.asset })) },
      createdAt: new Date().toISOString(),
    };

    await input.library.save(effect, new Map(clips.map((clip) => [clip.asset, clip.bytes])));

    return effect;
  }
}
