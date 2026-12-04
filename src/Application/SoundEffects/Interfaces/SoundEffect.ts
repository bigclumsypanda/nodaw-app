import type { SoundEffectSource } from "../Types/SoundEffectSource";

export interface SoundEffect
{
  readonly name: string;
  readonly description: string;
  readonly source: SoundEffectSource;
  readonly createdAt: string;
}
