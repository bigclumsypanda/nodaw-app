import type { SoundSwapSource } from "@/Application/Audio/Interfaces/SoundSwapSource";

// Full class strings: Tailwind must see them literally.
export const SOUND_SWAP_SOURCE_DOTS = {
  recorded: "bg-chart-2",
  modelled: "bg-chart-3",
  gm: "bg-chart-1",
  synth: "bg-chart-4",
} satisfies Record<SoundSwapSource, string>;
