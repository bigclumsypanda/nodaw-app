import type { SoundEffectStorePort } from "@/Application/Ports/Interfaces/SoundEffectStorePort";

import type { MockNativeBridge } from "../Models/MockNativeBridge";

export const soundEffectStoreMockMethods: ThisType<MockNativeBridge> & SoundEffectStorePort = {
  keepSoundEffectSample(this: MockNativeBridge, name: string, base64: string): Promise<void>
  {
    this.mockSoundEffectSamples.set(name, base64);

    return Promise.resolve();
  },

  loadSoundEffectSample(this: MockNativeBridge, name: string): Promise<string>
  {
    const base64 = this.mockSoundEffectSamples.get(name);

    return base64 === undefined ? Promise.reject(new Error("the library no longer has this effect's sample")) : Promise.resolve(base64);
  },

  pruneSoundEffectSamples(this: MockNativeBridge, keep: readonly string[]): Promise<void>
  {
    for (const name of [...this.mockSoundEffectSamples.keys()].filter((entry) => !keep.includes(entry))) {
      this.mockSoundEffectSamples.delete(name);
    }

    return Promise.resolve();
  },
};
