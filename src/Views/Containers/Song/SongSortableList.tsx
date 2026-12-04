import { closestCenter, DndContext, type DragEndEvent, PointerSensor, useSensor, useSensors } from "@dnd-kit/core";
import { restrictToHorizontalAxis, restrictToParentElement, restrictToVerticalAxis } from "@dnd-kit/modifiers";
import { horizontalListSortingStrategy, SortableContext, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { useRef } from "react";

import { SONG_DRAG_ACTIVATION_PX } from "@/Views/Models/Song/Config/SongDragConfig";
import type { SongSortableListProps } from "@/Views/Models/Song/Interfaces/SongSortableListProps";

const VERTICAL = [restrictToVerticalAxis, restrictToParentElement];
const HORIZONTAL = [restrictToHorizontalAxis, restrictToParentElement];

// Pointer events, not HTML drag and drop, so the window's native file drop handling never sees a reorder.
export function SongSortableList({ ids, axis, onMove, className, children }: SongSortableListProps)
{
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: SONG_DRAG_ACTIVATION_PX } }));
  const dragged = useRef(false);

  const release = (): void => {
    window.setTimeout(() => {
      dragged.current = false;
    }, 0);
  };

  const drop = (event: DragEndEvent): void => {
    release();

    const from = ids.indexOf(String(event.active.id));
    const to = event.over === null ? -1 : ids.indexOf(String(event.over.id));

    if (from !== -1 && to !== -1 && from !== to) {
      onMove(from, to);
    }
  };

  return (
    <DndContext
      collisionDetection={closestCenter}
      modifiers={axis === "y" ? VERTICAL : HORIZONTAL}
      sensors={sensors}
      onDragCancel={release}
      onDragEnd={drop}
      onDragStart={() => {
        dragged.current = true;
      }}
    >
      <SortableContext items={[...ids]} strategy={axis === "y" ? verticalListSortingStrategy : horizontalListSortingStrategy}>
        <div
          className={className}
          onClickCapture={(event) => {
            if (dragged.current) {
              event.stopPropagation();
              event.preventDefault();
            }
          }}
        >
          {children}
        </div>
      </SortableContext>
    </DndContext>
  );
}
