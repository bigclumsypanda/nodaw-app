import type { TakeClipPlacement } from "@/Application/Audio/Interfaces/TakeClipPlacement";

import type { SongAudioPlaying } from "../Interfaces/SongAudioPlaying";
import type { SongAudioClip } from "../Types/SongAudioClip";
import type { SongAudioPiece } from "../Types/SongAudioPiece";
import type { SongBoardCell } from "../Types/SongBoardCell";
import type { SongBoardColumn } from "../Types/SongBoardColumn";

export class SongBoardAudioCarry
{
  static apply(cells: readonly SongBoardCell[], columns: readonly SongBoardColumn[]): SongBoardCell[]
  {
    let playing: SongAudioPlaying | null = null;

    return cells.map((cell, index) => {
      const column = columns[index];
      const continues = (left: number): boolean => left > 0 && cells[index + 1] !== undefined && cells[index + 1]?.audio === null;
      const overhangs = (left: number): boolean => left > 0 && (cells[index + 1]?.audio ?? null) !== null;

      if (column === undefined) {
        return cell;
      }

      if (cell.audio !== null) {
        const { audio } = cell;
        const offset = audio.at - 1 + (audio.beat - 1) / audio.beats;

        if (offset >= column.bars) {
          playing = null;

          return { ...cell, piece: SongBoardAudioCarry.refused(audio, cell.selection, column) };
        }

        const bars = Math.max(0, Math.min(audio.songBars ?? Infinity, column.bars - offset));
        const end = SongBoardAudioCarry.seconds(audio.placed, bars);
        const left = (audio.songBars ?? Infinity) - bars;

        playing = { piece: { audio, selection: cell.selection, column }, before: bars, left, seconds: end, next: 0 };

        return {
          ...cell,
          piece: {
            ...playing.piece,
            cell: column,
            before: 0,
            start: offset,
            bars,
            seconds: end === null ? null : { start: 0, end },
            continued: false,
            continues: continues(left),
            overhangs: overhangs(left),
            refused: false,
          },
        };
      }

      if (playing === null || playing.left <= 0) {
        return cell;
      }

      const bars = Math.min(playing.left, column.bars);
      const start = playing.seconds;
      const length = SongBoardAudioCarry.seconds(playing.piece.audio.placed?.following[playing.next] ?? null, bars);
      const end = start === null || length === null ? null : start + length;

      const piece: SongAudioPiece = {
        ...playing.piece,
        cell: column,
        before: playing.before,
        start: 0,
        bars,
        seconds: start === null || end === null ? null : { start, end },
        continued: true,
        continues: continues(playing.left - bars),
        overhangs: overhangs(playing.left - bars),
        refused: false,
      };

      playing = { ...playing, before: playing.before + bars, left: playing.left - bars, seconds: end, next: playing.next + 1 };

      return { ...cell, piece };
    });
  }

  private static refused(audio: SongAudioClip, selection: SongAudioPiece["selection"], column: SongBoardColumn): SongAudioPiece
  {
    const bars = Math.min(1, column.bars);

    return {
      audio,
      selection,
      column,
      cell: column,
      before: 0,
      start: column.bars - bars,
      bars,
      seconds: null,
      continued: false,
      continues: false,
      overhangs: false,
      refused: true,
    };
  }

  private static seconds(section: Pick<TakeClipPlacement, "tempo" | "meterNum" | "meterDen"> | null, bars: number): number | null
  {
    return section === null ? null : (bars * section.meterNum * (4 / section.meterDen) * 60) / section.tempo;
  }
}
