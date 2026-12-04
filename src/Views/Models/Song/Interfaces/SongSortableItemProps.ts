import type { ReactNode } from "react";

import type { SongDragHandle } from "./SongDragHandle";

export interface SongSortableItemProps
{
  readonly id: string;
  readonly className?: string;
  readonly children: (handle: SongDragHandle) => ReactNode;
}
