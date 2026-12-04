import type { FxSlotDef } from "@/Domain/Music/Score/Types/ScoreAst";

import type { SongDragHandle } from "./SongDragHandle";

export interface MixEffectSlotRowProps
{
  readonly slot: FxSlotDef;
  readonly index: number;
  readonly count: number;
  readonly selected: boolean;
  readonly disabled: boolean;
  readonly onSelect: () => void;
  readonly onBypass: (bypass: boolean) => void;
  readonly onMove: (step: -1 | 1) => void;
  readonly onRemove: () => void;
  readonly handle?: SongDragHandle;
}
