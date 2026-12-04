import { SONG_BOARD_NOTE_LAYOUT, SONG_BOARD_ROW_HEIGHT } from "../Config/SongBoardZoomConfig";
import type { SongBoardNote } from "../Types/SongBoardNote";

export class SongBoardNotePath
{
  static readonly HEIGHT = SONG_BOARD_ROW_HEIGHT - SONG_BOARD_NOTE_LAYOUT.insetY;

  static width(cellWidth: number): number
  {
    return Math.max(1, cellWidth - SONG_BOARD_NOTE_LAYOUT.insetX);
  }

  static build(notes: readonly SongBoardNote[], width: number): string
  {
    const { thickness, floor, span, minLength } = SONG_BOARD_NOTE_LAYOUT;
    const cap = thickness / 2;
    const height = SongBoardNotePath.HEIGHT;
    const segments: string[] = [];

    for (const note of notes) {
      const left = note.start * width;
      const length = Math.max(note.length, minLength) * width;
      const from = left + cap;
      const to = Math.max(from, left + length - cap);
      const y = height - (floor + note.pitch * span) * height - cap;

      segments.push(`M${SongBoardNotePath.round(from)} ${SongBoardNotePath.round(y)}H${SongBoardNotePath.round(to)}`);
    }

    return segments.join("");
  }

  private static round(value: number): number
  {
    return Math.round(value * 10) / 10;
  }
}
