import type { DxParams } from "@/Application/Audio/Types/DxParams";

export interface SoundFmView
{
  readonly params: DxParams;
  readonly gainDb: number;
  readonly source: "patch" | "project" | "preset";
}
