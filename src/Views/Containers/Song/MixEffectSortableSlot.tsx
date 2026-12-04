import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { type SyntheticEvent, useMemo } from "react";

import { useStableHandlers } from "@/Views/Hooks/App/useStableHandlers";
import { cn } from "@/Views/Lib/Cn/cn";
import type { MixEffectSortableSlotProps } from "@/Views/Models/Song/Interfaces/MixEffectSortableSlotProps";

export function MixEffectSortableSlot({ id, disabled, children }: MixEffectSortableSlotProps)
{
  const { listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id, disabled });
  const stableListeners = useStableHandlers((listeners ?? {}) as Record<string, (event: SyntheticEvent) => void>);
  const handle = useMemo(() => ({ ref: setActivatorNodeRef, listeners: stableListeners, dragging: isDragging, disabled }), [disabled, isDragging, setActivatorNodeRef, stableListeners]);

  return (
    <div
      ref={setNodeRef}
      className={cn(isDragging && "relative z-40 rounded-md shadow-lg ring-1 ring-primary/30")}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      data-drag-active={isDragging ? "" : undefined}
    >
      {children(handle)}
    </div>
  );
}
