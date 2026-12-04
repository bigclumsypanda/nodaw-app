import type { ReverbSpace } from "../Types/ReverbSpace";

export const HEAVY_REVERB_SPACES: ReadonlySet<string> = new Set<string>(
  [
    "room-small",
    "room-warm",
    "studio",
    "plate-bright",
    "plate-dark",
    "hall",
    "hall-large",
    "cathedral",
    "ambient-wash",
    "shimmerless-pad",
    "chorus-hall",
  ] satisfies ReverbSpace[],
);

export const LIGHT_REVERB_SPACE: ReverbSpace = "fdn";

export const LIGHT_AMP_SIZE = 0;

export const LIGHT_POLYPHONY_KINDS: ReadonlySet<string> = new Set(["wavetable", "dx"]);
export const LIGHT_MAX_VOICES = 8;
