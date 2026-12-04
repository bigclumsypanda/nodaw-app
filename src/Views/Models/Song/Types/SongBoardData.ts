import type { SongBoardColumn } from "./SongBoardColumn";
import type { SongBoardGroup } from "./SongBoardGroup";

export interface SongBoardData
{
  readonly columns: readonly SongBoardColumn[];
  readonly groups: readonly SongBoardGroup[];
}
