import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { type SyntheticEvent, useMemo } from "react";

import { useStableHandlers } from "@/Views/Hooks/App/useStableHandlers";
import { cn } from "@/Views/Lib/Cn/cn";
import type { SongSortableItemProps } from "@/Views/Models/Song/Interfaces/SongSortableItemProps";
import { useEditLock } from "@/Views/Providers/EditLock/edit-lock-context";

export function SongSortableItem({ id, className, children }: SongSortableItemProps)
{
  const { locked } = useEditLock();
  const { listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id, disabled: locked });
  const stableListeners = useStableHandlers((listeners ?? {}) as Record<string, (event: SyntheticEvent) => void>);
  const handle = useMemo(() => ({ ref: setActivatorNodeRef, listeners: stableListeners, dragging: isDragging, disabled: locked }), [isDragging, locked, setActivatorNodeRef, stableListeners]);

  return (
    <div
      ref={setNodeRef}
      className={cn(className, isDragging && "relative z-40 shadow-lg ring-1 ring-primary/30")}
      data-drag-active={isDragging ? "" : undefined}
      style={{ transform: CSS.Translate.toString(transform), transition }}
    >
      {children(handle)}
    </div>
  );
}
