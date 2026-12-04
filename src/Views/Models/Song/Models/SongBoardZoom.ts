import {
  SONG_BOARD_DEFAULT_PIXELS_PER_BAR,
  SONG_BOARD_END_GUTTER,
  SONG_BOARD_FIT_MARGIN,
  SONG_BOARD_MAX_FIT_PIXELS_PER_BAR,
  SONG_BOARD_MAX_PIXELS_PER_BAR,
  SONG_BOARD_MIN_PIXELS_PER_BAR,
  SONG_BOARD_MIN_SECTION_WIDTH,
  SONG_BOARD_TRACK_HEADER_WIDTH,
} from "../Config/SongBoardZoomConfig";

export class SongBoardZoom
{
  static clamp(value: number): number
  {
    return Math.min(Math.max(Math.round(value), SONG_BOARD_MIN_PIXELS_PER_BAR), SONG_BOARD_MAX_PIXELS_PER_BAR);
  }

  static scale(current: number, factor: number): number
  {
    return SongBoardZoom.clamp(current * factor);
  }

  static locate(x: number, widths: readonly number[]): { readonly column: number; readonly share: number }
  {
    let left = 0;

    for (const [column, width] of widths.entries()) {
      if (x < left + width || column === widths.length - 1) {
        return { column, share: width <= 0 ? 0 : Math.min(1, Math.max(0, (x - left) / width)) };
      }

      left += width;
    }

    return { column: 0, share: 0 };
  }

  static position(at: { readonly column: number; readonly share: number }, widths: readonly number[]): number
  {
    return widths.slice(0, at.column).reduce((sum, width) => sum + width, 0) + at.share * (widths[at.column] ?? 0);
  }

  static columnWidth(bars: number, pixelsPerBar: number): number
  {
    return Math.max(bars * pixelsPerBar, SONG_BOARD_MIN_SECTION_WIDTH);
  }

  static contentWidth(widths: readonly number[]): number
  {
    return SONG_BOARD_TRACK_HEADER_WIDTH + widths.reduce((sum, width) => sum + width, 0) + SONG_BOARD_END_GUTTER;
  }

  static boardWidth(bars: readonly number[], pixelsPerBar: number): number
  {
    return SongBoardZoom.contentWidth(bars.map((count) => SongBoardZoom.columnWidth(count, pixelsPerBar))) + SONG_BOARD_FIT_MARGIN;
  }

  static fitPixelsPerBar(containerWidth: number, bars: readonly number[]): number
  {
    if (bars.length === 0 || containerWidth <= SONG_BOARD_TRACK_HEADER_WIDTH) {
      return SONG_BOARD_DEFAULT_PIXELS_PER_BAR;
    }

    for (let pixelsPerBar = SONG_BOARD_MAX_FIT_PIXELS_PER_BAR; pixelsPerBar > SONG_BOARD_MIN_PIXELS_PER_BAR; pixelsPerBar -= 1) {
      if (SongBoardZoom.boardWidth(bars, pixelsPerBar) <= containerWidth) {
        return pixelsPerBar;
      }
    }

    return SONG_BOARD_MIN_PIXELS_PER_BAR;
  }
}
