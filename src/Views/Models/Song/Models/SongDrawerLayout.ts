import {
  SONG_BOARD_MIN_HEIGHT,
  SONG_DRAWER_AUTO_COLLAPSE_MAX_WINDOW_HEIGHT,
  SONG_DRAWER_BOARD_GAP,
  SONG_DRAWER_COLLAPSED_HEIGHT,
  SONG_DRAWER_HEIGHT_SHARE,
  SONG_DRAWER_MAX_HEIGHT,
  SONG_DRAWER_MIN_HEIGHT,
} from "../Config/SongDrawerLayoutConfig";

export class SongDrawerLayout
{
  static autoHeight(availableHeight: number): number
  {
    if (availableHeight <= 0) {
      return SONG_DRAWER_MIN_HEIGHT;
    }

    return SongDrawerLayout.clampHeight(Math.round(availableHeight * SONG_DRAWER_HEIGHT_SHARE), availableHeight);
  }

  static clampHeight(height: number, availableHeight: number): number
  {
    const room = Math.max(availableHeight - SONG_BOARD_MIN_HEIGHT - SONG_DRAWER_BOARD_GAP, SONG_DRAWER_COLLAPSED_HEIGHT);
    const max = Math.max(Math.min(SONG_DRAWER_MAX_HEIGHT, room), SONG_DRAWER_COLLAPSED_HEIGHT);
    const min = Math.min(SONG_DRAWER_MIN_HEIGHT, max);

    return Math.round(Math.min(Math.max(height, min), max));
  }

  static shouldAutoCollapse(windowHeight: number): boolean
  {
    return windowHeight <= SONG_DRAWER_AUTO_COLLAPSE_MAX_WINDOW_HEIGHT;
  }
}
