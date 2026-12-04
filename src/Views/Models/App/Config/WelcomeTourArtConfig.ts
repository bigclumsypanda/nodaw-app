import { FolderOpen, Guitar, HardDrive, Library, Puzzle, Zap } from "lucide-react";

import type { WelcomeTourReadySong } from "../Interfaces/WelcomeTourReadySong";

export const WELCOME_TOUR_ART_MAX_SCALE = 1.8;

export const WELCOME_TOUR_SCORE_LINES: readonly string[] = [
  "song tempo=110",
  "form A:16 B:16",
  "track pad role=pad",
  "pad A,B chord",
];

export const WELCOME_TOUR_WAVEFORM: readonly number[] = [18, 34, 52, 40, 70, 88, 64, 96, 74, 50, 82, 60, 38, 66, 44, 28, 54, 36, 22, 14];

export const WELCOME_TOUR_READY_SONGS: readonly WelcomeTourReadySong[] = [
  { key: "song1", sections: [{ bars: 4, tone: "bg-chart-2/40" }, { bars: 8, tone: "bg-chart-3/40" }, { bars: 8, tone: "bg-chart-4/40" }, { bars: 4, tone: "bg-chart-2/40" }] },
  { key: "song2", sections: [{ bars: 8, tone: "bg-chart-1/40" }, { bars: 16, tone: "bg-chart-5/40" }, { bars: 8, tone: "bg-chart-3/40" }, { bars: 16, tone: "bg-chart-5/40" }] },
  { key: "song3", sections: [{ bars: 6, tone: "bg-chart-4/40" }, { bars: 10, tone: "bg-chart-2/40" }, { bars: 4, tone: "bg-chart-1/40" }] },
];

export const WELCOME_TOUR_STUDIO_TILES = [
  { key: "content", icon: Library, tone: "bg-chart-1/15 text-chart-1" },
  { key: "plugins", icon: Puzzle, tone: "bg-chart-3/15 text-chart-3" },
  { key: "libraries", icon: HardDrive, tone: "bg-chart-2/15 text-chart-2" },
  { key: "amps", icon: Guitar, tone: "bg-chart-5/15 text-chart-5" },
  { key: "soundEffects", icon: Zap, tone: "bg-chart-6/15 text-chart-6" },
  { key: "files", icon: FolderOpen, tone: "bg-chart-4/15 text-chart-4" },
] as const;
