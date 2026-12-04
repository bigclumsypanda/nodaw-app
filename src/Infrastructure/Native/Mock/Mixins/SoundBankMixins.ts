import type { SoundBankPort } from "@/Application/Ports/Interfaces/SoundBankPort";

import type { MockNativeBridge } from "../Models/MockNativeBridge";

export const soundBankMockMethods: ThisType<MockNativeBridge> & SoundBankPort = {
  pickSoundBank(this: MockNativeBridge): Promise<never>
  {
    this.calls.push("pickSoundBank");

    return Promise.reject(new Error("sound bank import is not available in dev:web"));
  },
};
