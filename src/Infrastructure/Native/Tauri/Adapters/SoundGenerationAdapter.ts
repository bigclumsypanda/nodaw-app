import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

import { NativeErrorMapper } from "@/Application/Errors/NativeErrorMapper";
import type { GeneratedSounds, SoundGenerationPort, SoundGenerationProgress, SoundGenerationRequest } from "@/Application/Ports/Interfaces/SoundGenerationPort";

import { SFX_PROGRESS_EVENT } from "../Config/SoundGenerationConfig";

export class SoundGenerationAdapter
{
  static create(): SoundGenerationPort
  {
    return {
      generateSounds: async (request: SoundGenerationRequest): Promise<GeneratedSounds> => {
        try {
          return await invoke<GeneratedSounds>("models.generate_sfx", { request });
        } catch (error) {
          throw NativeErrorMapper.fromPayload(error);
        }
      },
      cancelSoundGeneration: (): Promise<boolean> => invoke<boolean>("models.cancel_generate_sfx"),
      listenForSoundGenerationProgress: (listener: (progress: SoundGenerationProgress) => void): Promise<() => void> =>
        listen<unknown>(SFX_PROGRESS_EVENT, (event) => {
          const payload = event.payload as Partial<SoundGenerationProgress> | null;

          if (typeof payload?.done === "number" && typeof payload.total === "number") {
            listener({ done: payload.done, total: payload.total });
          }
        }),
    };
  }
}
