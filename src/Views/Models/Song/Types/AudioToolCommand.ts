import type { AudioEditTool } from "./AudioEditTool";

export type AudioToolCommand = AudioEditTool | "split" | "repeat" | "mute";
