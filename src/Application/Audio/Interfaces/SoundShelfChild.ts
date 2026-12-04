import type { SoundShelfMatch } from "./SoundShelfMatch";

export interface SoundShelfChild extends SoundShelfMatch
{
  readonly id: string;
  readonly title: string;
}
