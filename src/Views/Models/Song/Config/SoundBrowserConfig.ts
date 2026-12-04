import { Cable, LayoutGrid, Lightbulb, Puzzle } from "lucide-react";

import type { SoundGlyph } from "../Types/SoundGlyph";

export const SOUND_BROWSER_FITS = "fits";
export const SOUND_BROWSER_ALL = "all";
export const SOUND_BROWSER_PLUGINS = "plugins";

export const SOUND_BROWSER_FIXED_GLYPHS = {
  [SOUND_BROWSER_FITS]: { icon: Lightbulb },
  [SOUND_BROWSER_ALL]: { icon: LayoutGrid },
  [SOUND_BROWSER_PLUGINS]: { icon: Puzzle },
} satisfies Record<string, SoundGlyph>;

export const SOUND_SHELF_GLYPHS: Readonly<Record<string, SoundGlyph>> = {
  drums: { instrument: "drum-kit" },
  keys: { instrument: "grand-piano" },
  basses: { instrument: "electric-bass" },
  guitars: { instrument: "acoustic-guitar" },
  strings: { instrument: "string-section" },
  brass: { instrument: "trumpet" },
  winds: { instrument: "woodwinds" },
  mallets: { instrument: "xylophone" },
  plucked: { instrument: "harp" },
  voices: { instrument: "voice" },
  synths: { instrument: "synth" },
  sfx: { instrument: "sound-effect" },
};

export const SOUND_SHELF_ORDER: readonly string[] = ["drums", "basses", "keys", "guitars", "synths", "strings", "brass", "winds", "mallets", "plucked", "voices", "sfx"];

export const SOUND_UNKNOWN_GLYPH: SoundGlyph = { icon: Cable };
