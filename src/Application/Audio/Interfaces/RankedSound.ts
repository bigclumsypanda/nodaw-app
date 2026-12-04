import type { SearchableSound } from "./SearchableSound";

export interface RankedSound<Sound extends SearchableSound>
{
  readonly sound: Sound;
  readonly order: number;
  readonly exact: boolean;
  readonly nouns: number;
  readonly variants: number;
  readonly role: boolean;
  readonly family: boolean;
  readonly sfxAside: boolean;
  readonly score: number;
  readonly tier: number;
}
