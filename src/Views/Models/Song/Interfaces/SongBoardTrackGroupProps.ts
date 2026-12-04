import type { ReactNode } from "react";

import type { SongBoardGroup } from "../Types/SongBoardGroup";
import type { SongBoardRow } from "../Types/SongBoardRow";
import type { SongDragHandle } from "./SongDragHandle";

export interface SongBoardTrackGroupProps
{
  readonly group: SongBoardGroup;
  readonly renderRow: (row: SongBoardRow, handle: SongDragHandle | undefined) => ReactNode;
  readonly dragHandle: SongDragHandle;
  readonly onMoveTrack: (track: string, target: string) => void;
}
