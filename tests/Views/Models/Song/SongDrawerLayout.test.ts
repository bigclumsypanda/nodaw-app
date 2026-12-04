import { describe, expect, it } from "vitest";

import {
  SONG_BOARD_MIN_HEIGHT,
  SONG_DRAWER_AUTO_COLLAPSE_MAX_WINDOW_HEIGHT,
  SONG_DRAWER_BOARD_GAP,
  SONG_DRAWER_COLLAPSED_HEIGHT,
  SONG_DRAWER_MAX_HEIGHT,
  SONG_DRAWER_MIN_HEIGHT,
} from "@/Views/Models/Song/Config/SongDrawerLayoutConfig";
import { SongDrawerLayout } from "@/Views/Models/Song/Models/SongDrawerLayout";

describe("SongDrawerLayout", () => {
  it("takes about 38% of the shared space inside the allowed band", () => {
    expect(SongDrawerLayout.autoHeight(600)).toBe(228);
    expect(SongDrawerLayout.autoHeight(1_200)).toBe(456);
    expect(SongDrawerLayout.autoHeight(3_000)).toBe(SONG_DRAWER_MAX_HEIGHT);
    expect(SongDrawerLayout.autoHeight(400)).toBe(400 - SONG_BOARD_MIN_HEIGHT - SONG_DRAWER_BOARD_GAP);
    expect(SongDrawerLayout.autoHeight(0)).toBe(SONG_DRAWER_MIN_HEIGHT);
  });

  it("never squeezes the board plus the flex gap below its minimum", () => {
    expect(SongDrawerLayout.autoHeight(400)).toBe(128);
    expect(SongDrawerLayout.clampHeight(400, 400)).toBe(128);
    expect(SongDrawerLayout.autoHeight(250)).toBe(SONG_DRAWER_COLLAPSED_HEIGHT);
    expect(SongDrawerLayout.clampHeight(400, 250)).toBe(SONG_DRAWER_COLLAPSED_HEIGHT);
    expect(SongDrawerLayout.autoHeight(200)).toBe(SONG_DRAWER_COLLAPSED_HEIGHT);
  });

  it("clamps a dragged height to the band", () => {
    expect(SongDrawerLayout.clampHeight(1_000, 2_000)).toBe(SONG_DRAWER_MAX_HEIGHT);
    expect(SongDrawerLayout.clampHeight(10, 900)).toBe(SONG_DRAWER_MIN_HEIGHT);
    expect(SongDrawerLayout.clampHeight(300.6, 900)).toBe(301);
  });

  it("auto-collapses at 640 px window height and below", () => {
    expect(SongDrawerLayout.shouldAutoCollapse(SONG_DRAWER_AUTO_COLLAPSE_MAX_WINDOW_HEIGHT)).toBe(true);
    expect(SongDrawerLayout.shouldAutoCollapse(SONG_DRAWER_AUTO_COLLAPSE_MAX_WINDOW_HEIGHT + 1)).toBe(false);
  });
});
