import type { SoundSwapSource } from "@/Application/Audio/Interfaces/SoundSwapSource";

import type { SoundGlyph } from "./SoundGlyph";

export interface SoundBrowserRow
{
  readonly id: string;
  readonly name: string;
  readonly origin: string;
  readonly source: SoundSwapSource;
  readonly glyph: SoundGlyph;
  readonly about?: string;
}
