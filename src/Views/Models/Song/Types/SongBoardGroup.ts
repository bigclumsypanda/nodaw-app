import type { SongBoardRow } from "./SongBoardRow";

export interface SongBoardGroup
{
  readonly role: string;
  readonly rows: readonly SongBoardRow[];
}
