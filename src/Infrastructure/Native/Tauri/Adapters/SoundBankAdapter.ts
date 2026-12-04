import { invoke } from "@tauri-apps/api/core";

import type { PickedSoundBank, SoundBankPort } from "@/Application/Ports/Interfaces/SoundBankPort";

export class SoundBankAdapter
{
  static create(): SoundBankPort
  {
    return {
      pickSoundBank: (): Promise<PickedSoundBank | null> => invoke<PickedSoundBank | null>("sounds.pick_sysex"),
    };
  }
}
