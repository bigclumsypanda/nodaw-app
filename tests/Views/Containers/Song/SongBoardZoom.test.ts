import { describe, expect, it } from "vitest";

import {
  SONG_BOARD_DEFAULT_PIXELS_PER_BAR,
  SONG_BOARD_END_GUTTER,
  SONG_BOARD_FIT_MARGIN,
  SONG_BOARD_MAX_PIXELS_PER_BAR,
  SONG_BOARD_MIN_PIXELS_PER_BAR,
  SONG_BOARD_MIN_SECTION_WIDTH,
  SONG_BOARD_TRACK_HEADER_WIDTH,
} from "@/Views/Models/Song/Config/SongBoardZoomConfig";
import { SongBoardZoom } from "@/Views/Models/Song/Models/SongBoardZoom";

describe("SongBoardZoom", () => {
  it("keeps a minimum column width so 4-bar headers do not truncate", () => {
    expect(SongBoardZoom.columnWidth(4, 8)).toBe(SONG_BOARD_MIN_SECTION_WIDTH);
    expect(SongBoardZoom.columnWidth(8, 26)).toBe(208);
    expect(SongBoardZoom.boardWidth([4, 8], 26)).toBe(SONG_BOARD_TRACK_HEADER_WIDTH + SONG_BOARD_FIT_MARGIN + 104 + 208 + SONG_BOARD_END_GUTTER);
  });

  it("computes fit-to-width", () => {
    const bars = [4, 8, 8, 8, 8, 4];

    expect(SongBoardZoom.fitPixelsPerBar(1000, bars)).toBe(14);
    expect(SongBoardZoom.fitPixelsPerBar(400, [64, 64])).toBe(SONG_BOARD_MIN_PIXELS_PER_BAR);
  });

  it("clamps and steps zoom within the configured limits", () => {
    expect(SongBoardZoom.scale(SONG_BOARD_DEFAULT_PIXELS_PER_BAR, 1.25)).toBe(33);
    expect(SongBoardZoom.scale(9, 1 / 1.25)).toBe(SONG_BOARD_MIN_PIXELS_PER_BAR);
    expect(SongBoardZoom.clamp(1000)).toBe(SONG_BOARD_MAX_PIXELS_PER_BAR);
    expect(SongBoardZoom.clamp(1)).toBe(SONG_BOARD_MIN_PIXELS_PER_BAR);
  });

  it("finds the column share under a point and puts it back at another zoom", () => {
    const at = SongBoardZoom.locate(150, [100, 200]);

    expect(at).toEqual({ column: 1, share: 0.25 });
    expect(SongBoardZoom.position(at, [SONG_BOARD_MIN_SECTION_WIDTH, 400])).toBe(SONG_BOARD_MIN_SECTION_WIDTH + 100);
    expect(SongBoardZoom.locate(900, [100, 200])).toEqual({ column: 1, share: 1 });
  });
});
