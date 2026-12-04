import type { SoundEffect } from "@/Application/SoundEffects/Interfaces/SoundEffect";

export interface SoundEffectView
{
  readonly effect: SoundEffect;
  readonly origin: "library" | "project" | "builtin" | "pack";
  readonly label: string;
}
