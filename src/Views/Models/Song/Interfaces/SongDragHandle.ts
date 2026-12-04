import type { DraggableSyntheticListeners } from "@dnd-kit/core";

export interface SongDragHandle
{
  readonly ref: (element: HTMLElement | null) => void;
  readonly listeners: DraggableSyntheticListeners;
  readonly dragging: boolean;
  readonly disabled: boolean;
}
