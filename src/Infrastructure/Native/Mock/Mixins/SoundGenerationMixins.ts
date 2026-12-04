import type { SoundGenerationPort } from "@/Application/Ports/Interfaces/SoundGenerationPort";

import type { MockNativeBridge } from "../Models/MockNativeBridge";

export const soundGenerationMockMethods: ThisType<MockNativeBridge> & SoundGenerationPort = {
  generateSounds(this: MockNativeBridge): Promise<never>
  {
    this.calls.push("generateSounds");

    return Promise.reject(new Error("AI sound generation needs the desktop app"));
  },

  cancelSoundGeneration(this: MockNativeBridge): Promise<boolean>
  {
    this.calls.push("cancelSoundGeneration");

    return Promise.resolve(false);
  },

  listenForSoundGenerationProgress(this: MockNativeBridge): Promise<() => void>
  {
    return Promise.resolve(() => undefined);
  },
};
