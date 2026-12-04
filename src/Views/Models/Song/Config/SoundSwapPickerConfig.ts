import type { SoundSwapSourceFilter } from "../Types/SoundSwapSourceFilter";

export const SOUND_SWAP_SOURCE_FILTERS: readonly SoundSwapSourceFilter[] = ["all", "recorded", "modelled", "synth", "gm"];
export const SOUND_SWAP_FAMILIES: ReadonlySet<string> = new Set(["synth", "drum", "wavetable", "plaits", "fm", "rings", "elements", "fx", "sfx", "patch", "sfz", "sf2"]);
