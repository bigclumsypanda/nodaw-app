import type { ReactNode } from "react";

import type { SongDragHandle } from "./SongDragHandle";

export interface MixEffectSortableSlotProps
{
  readonly id: string;
  readonly disabled: boolean;
  readonly children: (handle: SongDragHandle) => ReactNode;
}
