import { Snowflake } from "lucide-react";
import { memo, useMemo } from "react";
import { useTranslation } from "react-i18next";

import { cn } from "@/Views/Lib/Cn/cn";
import { SONG_BOARD_COMPACT_NOTE_THICKNESS, SONG_BOARD_NOTE_LAYOUT } from "@/Views/Models/Song/Config/SongBoardZoomConfig";
import { SONG_CLIP_CELL_STYLES } from "@/Views/Models/Song/Config/SongClipCellStyles";
import type { SongBoardCellViewProps } from "@/Views/Models/Song/Interfaces/SongBoardCellViewProps";
import { SongBoardNotePath } from "@/Views/Models/Song/Models/SongBoardNotePath";
import { SongBoardRowHeight } from "@/Views/Models/Song/Models/SongBoardRowHeight";
import { SongRolePalette } from "@/Views/Models/Song/Models/SongRolePalette";

import { AudioClipBlock } from "./AudioClipBlock";

export const SongBoardCellView = memo(function SongBoardCellView({ row, cell, column, width, selected, clipSelected, onSelect, compact = false }: SongBoardCellViewProps) {
  const { t } = useTranslation("home");
  const tone = SongRolePalette.tone(row.role);
  const empty = cell.kind === "empty";
  const noteWidth = SongBoardNotePath.width(width);
  const notePath = useMemo(() => SongBoardNotePath.build(cell.notes, noteWidth), [cell.notes, noteWidth]);

  return (
    <button
      aria-label={t("bootstrap.boardCell", { track: row.name, label: column.label, kind: t(`bootstrap.boardKind.${cell.kind}`) })}
      aria-pressed={selected}
      className={cn(
        "group/cell relative shrink-0 border-r border-lane-grid text-left outline-none transition-[background-color,width] duration-200 ease-out group-data-zooming/board:transition-none focus-visible:bg-accent/40",
        empty && "hover:bg-accent/30",
        selected && empty && "bg-accent/50",
      )}
      data-board-section={column.section}
      data-cell-clip={empty ? undefined : JSON.stringify(cell.selection)}
      data-testid={`song-cell-${row.id}-${column.label}`}
      style={{ width: `${width}px`, height: SongBoardRowHeight.of(row, compact) }}
      type="button"
      onClick={() => onSelect(cell.selection, column)}
    >
      <span
        aria-hidden="true"
        className={cn(
          "absolute inset-x-0.5 inset-y-1.5 overflow-hidden rounded-md border transition-[filter,box-shadow] group-hover/cell:brightness-110",
          tone.block,
          SONG_CLIP_CELL_STYLES[cell.kind],
          selected && "ring-2 ring-primary ring-offset-1 ring-offset-lane",
        )}
      >
        {notePath !== "" && (
          <svg className={cn("absolute inset-0 size-full opacity-85", tone.note)} preserveAspectRatio="none" viewBox={`0 0 ${noteWidth} ${SongBoardNotePath.HEIGHT}`}>
            <path
              d={notePath}
              fill="none"
              stroke="currentColor"
              strokeLinecap="round"
              strokeWidth={compact ? SONG_BOARD_COMPACT_NOTE_THICKNESS : SONG_BOARD_NOTE_LAYOUT.thickness}
              vectorEffect="non-scaling-stroke"
            />
          </svg>
        )}
      </span>
      {cell.piece !== null && <AudioClipBlock cellBars={column.bars} piece={cell.piece} selected={clipSelected} tone={tone} width={width} onSelect={onSelect} />}
      {cell.override && (
        <span
          aria-hidden="true"
          className="absolute top-2.5 left-2 size-1.5 rounded-full bg-chart-5 ring-2 ring-lane"
          data-testid={`song-cell-override-${row.id}-${column.label}`}
          title={t("bootstrap.boardOverride")}
        />
      )}
      {cell.frozen && <Snowflake aria-hidden="true" className="absolute top-2.5 right-2 size-3 text-info" data-testid={`song-cell-frozen-${row.id}-${column.label}`} />}
    </button>
  );
});
