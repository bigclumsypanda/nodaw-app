import type { SoundShelfChild } from "./SoundShelfChild";
import type { SoundShelfMatch } from "./SoundShelfMatch";

export interface SoundShelfRule
{
  readonly id: string;
  readonly title: string;
  readonly claims?: SoundShelfMatch;
  readonly match?: SoundShelfMatch;
  readonly children: readonly SoundShelfChild[];
}
