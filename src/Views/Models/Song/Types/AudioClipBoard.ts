import type { SongBoardCell } from "./SongBoardCell";
import type { SongBoardColumn } from "./SongBoardColumn";

export type AudioClipBoard = { readonly columns: readonly SongBoardColumn[]; readonly cells: readonly SongBoardCell[] };
