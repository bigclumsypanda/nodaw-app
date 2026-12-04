import type { SongBoardRow } from "./SongBoardRow";

export interface SongBoardRowBlock
{
  readonly head: SongBoardRow;
  readonly layers: readonly SongBoardRow[];
}
