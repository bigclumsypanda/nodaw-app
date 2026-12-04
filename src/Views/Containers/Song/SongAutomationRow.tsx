import { X } from "lucide-react";
import { memo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { PluginEffectTargets } from "@/Application/Plugins/Models/PluginEffectTargets";
import { Button } from "@/Views/Components/Ui/button";
import { usePluginLaneStart } from "@/Views/Hooks/Song/usePluginLaneStart";
import { usePluginParamLookup } from "@/Views/Hooks/Song/usePluginParamLookup";
import { cn } from "@/Views/Lib/Cn/cn";
import { DragFocus } from "@/Views/Lib/Drag/DragFocus";
import { FineDrag } from "@/Views/Lib/Drag/FineDrag";
import { SONG_BOARD_TRACK_HEADER_WIDTH } from "@/Views/Models/Song/Config/SongBoardZoomConfig";
import type { SongAutomationCell } from "@/Views/Models/Song/Interfaces/SongAutomationCell";
import type { SongAutomationRowProps } from "@/Views/Models/Song/Interfaces/SongAutomationRowProps";
import { SongAutomationLanes } from "@/Views/Models/Song/Models/SongAutomationLanes";
import { SongAutomationTargetLabel } from "@/Views/Models/Song/Models/SongAutomationTargetLabel";
import type { SongBoardColumn } from "@/Views/Models/Song/Types/SongBoardColumn";
import { useEditLock } from "@/Views/Providers/EditLock/edit-lock-context";
import { usePlugins } from "@/Views/Providers/Plugins/plugins-context";

const LANE_HEIGHT = 44;
const DOT_RADIUS = 4;
const DRAG_THRESHOLD = 0.01;

interface Drag
{
  readonly column: number;
  readonly index: number;
  readonly x: number;
  readonly y: number;
  readonly moved: boolean;
}

function local(event: { readonly clientX: number; readonly clientY: number }, element: Element): { x: number; y: number }
{
  const box = element.getBoundingClientRect();

  return { x: (event.clientX - box.left) / Math.max(1, box.width), y: 1 - (event.clientY - box.top) / Math.max(1, box.height) };
}

export const SongAutomationRow = memo(function SongAutomationRow({ score, track, lane, columns, widths, onCommands }: SongAutomationRowProps) {
  const { t } = useTranslation("home");
  const { locked } = useEditLock();
  const [drag, setDrag] = useState<Drag | null>(null);
  const fine = useRef<FineDrag | null>(null);
  const index = usePlugins()?.services.index ?? null;
  const plugin = usePluginParamLookup(score);
  const laneStart = usePluginLaneStart();
  const label = SongAutomationTargetLabel.of(lane.target, index === null ? null : PluginEffectTargets.name(score, track, lane.target, index));
  const owner = SongAutomationTargetLabel.owner(track);
  const targetName = owner === null ? t(label.key, label.values) : `${t(owner.key, owner.values)} · ${t(label.key, label.values)}`;

  const commit = (cell: SongAutomationCell, column: SongBoardColumn, moved: Drag): void => {
    if (cell.line !== null) {
      onCommands(SongAutomationLanes.movePoint(score, cell.line, moved.index, { x: moved.x, y: moved.y, bars: column.bars }, plugin));
    }
  };

  return (
    <div className="flex border-b border-lane-grid bg-lane/40" data-testid={`song-automation-${track}-${lane.target}`}>
      <div className="sticky left-0 z-10 flex shrink-0 items-center gap-2 border-r bg-card px-3 text-xs text-muted-foreground" style={{ width: SONG_BOARD_TRACK_HEADER_WIDTH, height: LANE_HEIGHT }}>
        <span className="truncate">{t("bootstrap.boardAutomationLane", { target: targetName })}</span>
        <Button
          aria-label={t("bootstrap.boardAutomationRemove", { target: targetName })}
          className="ml-auto size-6"
          disabled={locked}
          size="icon"
          type="button"
          variant="ghost"
          onClick={() => onCommands(SongAutomationLanes.removeLane(track, lane.target))}
        >
          <X aria-hidden="true" />
        </Button>
      </div>
      {columns.map((column, columnIndex) => {
        const cell = lane.cells[columnIndex] ?? { line: null, dots: [] };
        const width = widths[columnIndex] ?? 0;
        const dots = cell.dots.map((dot) => (drag !== null && drag.column === columnIndex && drag.index === dot.index ? { ...dot, x: drag.x, y: drag.y } : dot));
        const path = dots.map((dot, index) => `${index === 0 ? "M" : "L"}${dot.x * width},${(1 - dot.y) * LANE_HEIGHT}`).join(" ");

        return (
          <div
            key={column.index}
            className={cn("relative shrink-0 border-r border-lane-grid", cell.line === null && "hover:bg-accent/20")}
            data-testid={`song-automation-cell-${track}-${lane.target}-${column.label}`}
            style={{ width, height: LANE_HEIGHT }}
            title={cell.line === null ? t("bootstrap.boardAutomationAddLine") : undefined}
            onDoubleClick={(event) => {
              if (locked) {
                return;
              }

              const at = local(event, event.currentTarget);

              if (cell.line !== null) {
                onCommands(SongAutomationLanes.addPoint(score, cell.line, { ...at, bars: column.bars }, plugin));

                return;
              }

              if (!SongAutomationLanes.isPluginParam(lane.target)) {
                onCommands(SongAutomationLanes.addLane(score, track, lane.target, column, plugin));

                return;
              }

              void laneStart(score, track, lane.target).then((start) => onCommands(SongAutomationLanes.addLane(score, track, lane.target, column, SongAutomationLanes.startingAt(plugin, start))));
            }}
          >
            {path !== "" && (
              <svg className="absolute inset-0 size-full overflow-visible text-primary" aria-hidden="true">
                <path d={path} fill="none" stroke="currentColor" strokeWidth={1.5} />
                {dots.map((dot) => (
                  <circle
                    key={dot.index}
                    className={cn("fill-background stroke-current data-drag-active:fill-primary", !locked && "cursor-grab hover:fill-primary/30 active:cursor-grabbing")}
                    cx={dot.x * width}
                    cy={(1 - dot.y) * LANE_HEIGHT}
                    data-testid={`song-automation-point-${track}-${lane.target}-${column.label}-${dot.index}`}
                    r={DOT_RADIUS}
                    strokeWidth={1.5}
                    onContextMenu={(event) => {
                      event.preventDefault();

                      if (!locked && cell.line !== null) {
                        onCommands(SongAutomationLanes.removePoint(cell.line, dot.index));
                      }
                    }}
                    onPointerDown={(event) => {
                      if (locked || event.button !== 0) {
                        return;
                      }

                      event.stopPropagation();
                      event.currentTarget.setPointerCapture(event.pointerId);
                      DragFocus.follow(event.currentTarget, event);
                      fine.current = new FineDrag(event);
                      setDrag({ column: columnIndex, index: dot.index, x: dot.x, y: dot.y, moved: false });
                    }}
                    onPointerMove={(event) => {
                      const svg = event.currentTarget.ownerSVGElement;

                      if (drag !== null && svg !== null) {
                        const at = local(fine.current?.move(event) ?? event, svg);

                        setDrag({ ...drag, ...at, moved: drag.moved || Math.hypot(at.x - dot.x, at.y - dot.y) > DRAG_THRESHOLD });
                      }
                    }}
                    onPointerUp={() => {
                      if (drag !== null && drag.moved && !locked) {
                        commit(cell, column, drag);
                      }

                      setDrag(null);
                    }}
                    onPointerCancel={() => setDrag(null)}
                    onDoubleClick={(event) => event.stopPropagation()}
                  >
                    <title>{SongAutomationLanes.label(lane.target, cell.line?.points[dot.index]?.value ?? 0)}</title>
                  </circle>
                ))}
              </svg>
            )}
          </div>
        );
      })}
    </div>
  );
});
