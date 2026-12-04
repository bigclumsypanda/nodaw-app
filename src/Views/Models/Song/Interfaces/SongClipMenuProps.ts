import type { ReactNode } from "react";

import type { ClipSelection } from "../Types/ClipSelection";

export interface SongClipMenuProps
{
  readonly onOpen: (clip: ClipSelection) => void;
  readonly onRemove: (clip: ClipSelection) => void;
  readonly children: ReactNode;
}
