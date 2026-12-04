import { invoke } from "@tauri-apps/api/core";

import { NativeErrorMapper } from "@/Application/Errors/NativeErrorMapper";
import type { SoundEffectStorePort } from "@/Application/Ports/Interfaces/SoundEffectStorePort";

export class SoundEffectStoreAdapter
{
  static create(): SoundEffectStorePort
  {
    return {
      keepSoundEffectSample: (name, base64) => SoundEffectStoreAdapter.call<void>("sound_effects.keep_sample", { request: { name, base64 } }),
      loadSoundEffectSample: async (name) => (await SoundEffectStoreAdapter.call<{ readonly base64: string }>("sound_effects.load_sample", { request: { name } })).base64,
      pruneSoundEffectSamples: (keep) => SoundEffectStoreAdapter.call<void>("sound_effects.prune_samples", { request: { keep } }),
    };
  }

  private static async call<T>(command: string, args: Record<string, unknown>): Promise<T>
  {
    try {
      return await invoke<T>(command, args);
    } catch (error) {
      throw NativeErrorMapper.fromPayload(error);
    }
  }
}
