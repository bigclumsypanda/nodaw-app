import type { InstrumentChainId } from "@/Application/Audio/Config/InstrumentChainsConfig";

import type { SoundGlyph } from "../Types/SoundGlyph";

export const SOUND_CHAIN_GROUPS: readonly { readonly id: string; readonly glyph: SoundGlyph; readonly chains: readonly InstrumentChainId[] }[] = [
  { id: "guitar", glyph: { kind: "guitar" }, chains: ["guitar-clean", "guitar-crunch", "guitar-lead", "guitar-high-gain"] },
  { id: "bass", glyph: { kind: "bass-guitar" }, chains: ["bass-di", "bass-amp"] },
  { id: "keys", glyph: { kind: "epiano" }, chains: ["epiano", "tape-keys"] },
  { id: "synth", glyph: { kind: "synth-poly" }, chains: ["pad-lush", "pluck-room", "lead-delay", "synth-bass"] },
];

export const SOUND_CHAIN_GEAR_GROUPS: ReadonlySet<string> = new Set(["guitar", "bass"]);
