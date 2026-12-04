import { TAKE_STEMS } from "@/Domain/Music/Score/Config/ScorePatterns";

export const TAKE_USE_IN_SONG = {
  stems: TAKE_STEMS,
  whole: "whole",
  maxBars: 512,
} as const;
