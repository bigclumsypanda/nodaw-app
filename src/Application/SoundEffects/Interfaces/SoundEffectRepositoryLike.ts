import type { SoundEffect } from "./SoundEffect";

export interface SoundEffectRepositoryLike
{
  load(): Promise<readonly SoundEffect[]>;
  put(effect: SoundEffect): Promise<void>;
  remove(name: string): Promise<void>;
}
