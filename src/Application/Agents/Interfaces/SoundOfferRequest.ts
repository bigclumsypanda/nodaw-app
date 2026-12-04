import type { SoundOfferPart } from "./SoundOfferPart";

export interface SoundOfferRequest
{
  readonly title: string;
  readonly chords: string | null;
  readonly parts: readonly SoundOfferPart[];
}
