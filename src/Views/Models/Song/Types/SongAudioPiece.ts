import type { ClipSelection } from "./ClipSelection";
import type { SongAudioClip } from "./SongAudioClip";
import type { SongBoardColumn } from "./SongBoardColumn";

export interface SongAudioPiece
{
  readonly audio: SongAudioClip;
  readonly selection: ClipSelection;
  readonly column: SongBoardColumn;
  readonly cell: SongBoardColumn;
  readonly before: number;
  readonly start: number;
  readonly bars: number;
  readonly seconds: { readonly start: number; readonly end: number } | null;
  readonly continued: boolean;
  readonly continues: boolean;
  readonly overhangs: boolean;
  readonly refused: boolean;
}
