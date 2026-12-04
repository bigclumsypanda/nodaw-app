import type { ClipSelection } from "../Types/ClipSelection";
import type { SongBoardCell } from "../Types/SongBoardCell";
import type { SongBoardColumn } from "../Types/SongBoardColumn";
import type { SongBoardRow } from "../Types/SongBoardRow";

export interface SongBoardCellViewProps
{
  readonly row: SongBoardRow;
  readonly cell: SongBoardCell;
  readonly column: SongBoardColumn;
  readonly width: number;
  readonly selected: boolean;
  readonly clipSelected: boolean;
  readonly compact?: boolean;
  readonly onSelect: (cell: ClipSelection, column: SongBoardColumn) => void;
}
