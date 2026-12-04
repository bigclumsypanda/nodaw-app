import { SONG_BOARD_COMPACT_ROW_HEIGHT, SONG_BOARD_EFFECT_LINE_HEIGHT, SONG_BOARD_ROW_HEIGHT } from "../Config/SongBoardZoomConfig";
import type { SongBoardRow } from "../Types/SongBoardRow";

export class SongBoardRowHeight
{
  static of(row: Pick<SongBoardRow, "effects">, compact = false): number
  {
    return compact ? SONG_BOARD_COMPACT_ROW_HEIGHT : SONG_BOARD_ROW_HEIGHT + Math.max(1, row.effects.length) * SONG_BOARD_EFFECT_LINE_HEIGHT;
  }
}
