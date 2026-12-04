import { BASS_APPROACH, BASS_GHOST, BASS_STYLES, CHORD_STYLES, PIANO_LEFT_HANDS, PICK_PATTERNS } from "@/Domain/Music/Expansion/Config/IdiomData";

import type { ClipParamSpec } from "../Types/ClipParamSpec";

export const CLIP_STYLE_NONE = "none";

export const CLIP_PARAM_DEFAULT = "__default";

export const CLIP_STYLES = { chord: CHORD_STYLES, line: BASS_STYLES } as const;

const GUITAR_TUNING: ClipParamSpec = { kind: "choice", name: "tuning", labelKey: "tuning", options: ["standard", "drop-d", "half-step-down", "dadgad", "open-g"], fallback: "standard" };

const bassParams = (style: keyof typeof BASS_APPROACH): readonly ClipParamSpec[] => [
  { kind: "unit", name: "approach", labelKey: "approach", fallback: BASS_APPROACH[style] },
  { kind: "unit", name: "ghost", labelKey: "ghost", fallback: BASS_GHOST.chance },
  { kind: "unit", name: "slide", labelKey: "slide", fallback: 0 },
  { kind: "choice", name: "tuning", labelKey: "tuning", options: ["bass", "bass-5"], fallback: "bass" },
];

export const CLIP_STYLE_PARAMS: Readonly<Record<string, readonly ClipParamSpec[]>> = {
  strum: [{ kind: "unit", name: "strum.speed", labelKey: "strumSpeed", fallback: 0.5 }, GUITAR_TUNING],
  pick: [{ kind: "choice", name: "pick", labelKey: "pick", options: Object.keys(PICK_PATTERNS), fallback: "travis" }, GUITAR_TUNING],
  piano: [{ kind: "choice", name: "lh", labelKey: "leftHand", options: PIANO_LEFT_HANDS, fallback: "octave" }, { kind: "unit", name: "roll", labelKey: "roll", fallback: 0 }],
  root8: bassParams("root8"),
  walking: bassParams("walking"),
  octave: bassParams("octave"),
  syncopated: bassParams("syncopated"),
};
