import { GripVertical } from "lucide-react";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";

import { cn } from "@/Views/Lib/Cn/cn";
import type { SongBoardTrackGroupProps } from "@/Views/Models/Song/Interfaces/SongBoardTrackGroupProps";
import { SongBoardRowBlocks } from "@/Views/Models/Song/Models/SongBoardRowBlocks";
import { SongRolePalette } from "@/Views/Models/Song/Models/SongRolePalette";

import { SongSortableItem } from "./SongSortableItem";
import { SongSortableList } from "./SongSortableList";

export function SongBoardTrackGroup({ group, renderRow, onMoveTrack, dragHandle }: SongBoardTrackGroupProps)
{
  const { t } = useTranslation("home");
  const blocks = useMemo(() => SongBoardRowBlocks.of(group.rows), [group.rows]);
  const ids = blocks.map((block) => block.head.id);

  return (
    <div>
      <div className="flex h-7 items-center border-b border-lane-grid bg-muted/50">
        <div
          ref={dragHandle.ref}
          aria-disabled={dragHandle.disabled}
          aria-label={t("bootstrap.boardDragGroup", { role: group.role })}
          className={cn(
            "sticky left-0 flex h-full cursor-grab touch-none items-center gap-1.5 pr-3 pl-1 text-muted-foreground transition-colors hover:text-foreground active:cursor-grabbing",
            dragHandle.dragging && "cursor-grabbing text-foreground",
            dragHandle.disabled && "cursor-default hover:text-muted-foreground [&>svg]:opacity-40",
          )}
          data-testid={`song-group-grip-${group.role}`}
          role="button"
          {...dragHandle.listeners}
        >
          <GripVertical aria-hidden="true" className="size-3.5" />
          <span aria-hidden="true" className={cn("size-2 rounded-full", SongRolePalette.tone(group.role).solid)} />
          <span className="text-[11px] font-semibold tracking-wider uppercase">{group.role}</span>
        </div>
      </div>
      <SongSortableList axis="y" ids={ids} onMove={(from, to) => onMoveTrack(ids[from] ?? "", ids[to] ?? "")}>
        {blocks.map((block) => (
          <SongSortableItem key={block.head.id} className="bg-lane" id={block.head.id}>
            {(handle) => (
              <>
                {renderRow(block.head, block.head.layer ? undefined : handle)}
                {block.layers.map((layer) => renderRow(layer, undefined))}
              </>
            )}
          </SongSortableItem>
        ))}
      </SongSortableList>
    </div>
  );
}
