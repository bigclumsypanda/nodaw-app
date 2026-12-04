import type { AudioToolCommand } from "../Types/AudioToolCommand";

export const AUDIO_TOOLS = {
  noteMs: 5_000,
} as const;

export const AUDIO_TOOL_KEYS: Readonly<Record<"1" | "2" | "3" | "4" | "5" | "e" | "d" | "0", AudioToolCommand>> = {
  "1": "move",
  "2": "slip",
  "3": "fade",
  "4": "gain",
  "5": "cut",
  e: "split",
  d: "repeat",
  "0": "mute",
};
