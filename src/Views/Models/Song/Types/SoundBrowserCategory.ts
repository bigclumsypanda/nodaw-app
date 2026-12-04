import type { SoundGlyph } from "./SoundGlyph";

export interface SoundBrowserCategory
{
  readonly id: string;
  readonly glyph: SoundGlyph;
  readonly count: number | null;
}
