import type { BASS_STYLES } from "../Config/IdiomData";

export type BassStyle = (typeof BASS_STYLES)[number];

export type BassStep = { readonly offset: number; readonly length: number; readonly pitch: number; readonly accent: boolean; readonly dead: boolean };
