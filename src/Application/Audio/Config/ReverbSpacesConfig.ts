import type { BusReverbBinding } from "@/Application/Audio/Interfaces/BusReverbBinding";
import type { ReverbSpace } from "@/Application/Audio/Types/ReverbSpace";

export const REVERB_SPACES: Readonly<Record<ReverbSpace, string>> = {
  "room-small": "small room, ~0.6 s",
  "room-warm": "warm, darker room, ~0.8 s",
  studio: "studio live room, ~1 s",
  "plate-bright": "bright plate, ~1.7 s",
  "plate-dark": "dark plate, ~2.2 s",
  hall: "concert hall, ~2.5 s",
  "hall-large": "large hall, ~3.6 s",
  cathedral: "cathedral, ~6 s",
  "ambient-wash": "very long modulated wash, ~9 s",
  "shimmerless-pad": "long smooth pad space without shimmer, ~5 s",
  galactic: "Airwindows Galactic, huge and spacious, ~6.5 s",
  verbity: "Airwindows Verbity, natural room-to-hall, ~2 s",
  kplate: "Airwindows plate (EMT 140 style), ~2.6 s",
  kcathedral: "Airwindows cathedral, ~5 s",
  "chorus-hall": "lush chorused digital hall (Faust JPverb), ~3.5 s",
  fdn: "NoDAW's own feedback delay network, ~2.9 s",
};

export const DEFAULT_REVERB_SPACE: ReverbSpace = "plate-dark";

export const DEFAULT_ROOM_BUS_SPACE: ReverbSpace = "room-small";

export const FX_BUS_REVERB_KEYS: BusReverbBinding = { space: "reverb", room: "room", lowCut: "reverb.lowcut", highCut: "reverb.highcut", defaultSpace: DEFAULT_REVERB_SPACE };

export const ROOM_BUS_REVERB_KEYS: BusReverbBinding = { space: "room.reverb", room: "room.room", lowCut: "room.lowcut", highCut: "room.highcut", defaultSpace: DEFAULT_ROOM_BUS_SPACE };

export const DEFAULT_REVERB_ROOM = 0.5;

export const REVERB_RETURN_LOW_CUT_HZ = 180;
export const REVERB_RETURN_HIGH_CUT_HZ = 12_000;
export const REVERB_RETURN_CUT_RANGE_HZ: readonly [number, number] = [0, 20_000];

export const DEFAULT_REVERB_BPM = 120;
export const REVERB_PREDELAY_NOTE_FRACTION = 1 / 16;
export const REVERB_PREDELAY_RANGE_MS: readonly [number, number] = [10, 40];
