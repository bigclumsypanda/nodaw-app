import type { SoundArticulations } from "./SoundArticulations";

export interface ArticulationBinding
{
  readonly sound: string;
  readonly articulations: SoundArticulations;
  readonly path: string;
  readonly gainDb: number;
  readonly trackArticulation: string | null;
}
