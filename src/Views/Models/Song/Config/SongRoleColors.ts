import type { SongRoleTone } from "../Types/SongRoleTone";

// Full class strings: Tailwind must see them literally.
export const SONG_ROLE_TONES: readonly SongRoleTone[] = [
  { solid: "bg-chart-1", block: "border-chart-1/45 bg-chart-1/15", note: "text-chart-1" },
  { solid: "bg-chart-2", block: "border-chart-2/45 bg-chart-2/15", note: "text-chart-2" },
  { solid: "bg-chart-3", block: "border-chart-3/45 bg-chart-3/15", note: "text-chart-3" },
  { solid: "bg-chart-4", block: "border-chart-4/45 bg-chart-4/15", note: "text-chart-4" },
  { solid: "bg-chart-5", block: "border-chart-5/45 bg-chart-5/15", note: "text-chart-5" },
  { solid: "bg-chart-6", block: "border-chart-6/45 bg-chart-6/15", note: "text-chart-6" },
  { solid: "bg-chart-7", block: "border-chart-7/45 bg-chart-7/15", note: "text-chart-7" },
  { solid: "bg-chart-8", block: "border-chart-8/45 bg-chart-8/15", note: "text-chart-8" },
];

export const SONG_ROLE_TONE_INDEX: Readonly<Record<string, number>> = {
  drums: 0,
  percussion: 0,
  bass: 1,
  strings: 1,
  keys: 2,
  guitar: 2,
  pad: 3,
  brass: 3,
  lead: 4,
  melody: 4,
  fx: 5,
  vocal: 6,
  arp: 7,
};
