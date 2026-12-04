import { ChevronLeft, ChevronRight, Copy, GripVertical, Trash2 } from "lucide-react";
import { memo } from "react";
import { useTranslation } from "react-i18next";

import { Badge } from "@/Views/Components/Ui/badge";
import { Button } from "@/Views/Components/Ui/button";
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuTrigger } from "@/Views/Components/Ui/context-menu";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/Views/Components/Ui/tooltip";
import { cn } from "@/Views/Lib/Cn/cn";
import type { SongDragHandle } from "@/Views/Models/Song/Interfaces/SongDragHandle";
import { SongPartSelectionModel } from "@/Views/Models/Song/Models/SongPartSelectionModel";
import type { SongBoardColumn } from "@/Views/Models/Song/Types/SongBoardColumn";
import type { SongPartClickMode } from "@/Views/Models/Song/Types/SongPartClickMode";
import type { SongVariantPreview } from "@/Views/Models/Song/Types/SongSelection";
import { useEditLock } from "@/Views/Providers/EditLock/edit-lock-context";

export interface SongSectionHeaderProps
{
  readonly column: SongBoardColumn;
  readonly width: number;
  readonly selected: boolean;
  readonly looped: boolean;
  readonly loopStart: boolean;
  readonly loopEnd: boolean;
  readonly previewVariant: SongVariantPreview | null;
  readonly canMoveLeft: boolean;
  readonly canMoveRight: boolean;
  readonly onSelect: (column: SongBoardColumn, mode: SongPartClickMode) => void;
  readonly dragHandle?: SongDragHandle;
  readonly onAuditionVariant: (columnIndex: number, variant: string | null) => void;
  readonly onKeepVariant: (columnIndex: number, variant: string | null) => void;
  readonly onMove: (from: number, to: number) => void;
  readonly onDuplicate: (column: SongBoardColumn) => void;
  readonly onRemove: (index: number) => void;
}

export const SongSectionHeader = memo(function SongSectionHeader({
  column,
  width,
  selected,
  looped,
  loopStart,
  loopEnd,
  previewVariant,
  canMoveLeft,
  canMoveRight,
  onSelect,
  onAuditionVariant,
  onKeepVariant,
  onMove,
  onDuplicate,
  onRemove,
  dragHandle,
}: SongSectionHeaderProps) {
  const { t } = useTranslation("home");
  const { locked } = useEditLock();

  const isPreview = (variant: string | null): boolean => previewVariant !== null && previewVariant.columnIndex === column.index && (previewVariant.variant ?? null) === variant;

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <div
          className={cn(
            "group/section relative flex shrink-0 flex-col gap-1 border-r border-lane-grid px-1.5 pt-1.5 pb-2 transition-[background-color,width] duration-200 ease-out group-data-zooming/board:transition-none",
            looped && "bg-primary/8",
          )}
          data-testid={`song-section-${column.index}`}
          style={{ width: `${width}px` }}
        >
          <div className="relative min-w-0">
            <button
              aria-label={t("bootstrap.boardSelectSection", { label: column.label })}
              aria-pressed={selected}
              className={cn(
                "flex w-full min-w-0 flex-col items-start rounded-md px-1.5 py-1 text-left outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring",
                selected && "bg-primary/15 text-primary ring-1 ring-primary/40 ring-inset hover:bg-primary/20",
              )}
              title={t("bootstrap.boardLoopHint")}
              type="button"
              onClick={(event) => onSelect(column, SongPartSelectionModel.modeOf(event))}
            >
              <span className="w-full truncate text-[13px] leading-tight font-semibold">{column.section}</span>
              <span className={cn("text-[11px] leading-tight text-muted-foreground tabular-nums", selected && "text-primary/75")}>{t("bootstrap.boardBars", { bars: column.bars })}</span>
            </button>
            {dragHandle !== undefined && (
              <span
                ref={dragHandle.ref}
                aria-label={t("bootstrap.boardDragSection", { label: column.label })}
                aria-disabled={dragHandle.disabled}
                className={cn(
                  "absolute top-1 right-0.5 flex size-5 cursor-grab touch-none items-center justify-center rounded text-muted-foreground opacity-0 transition-opacity group-hover/section:opacity-100 hover:bg-accent hover:text-foreground active:cursor-grabbing",
                  dragHandle.dragging && "cursor-grabbing opacity-100",
                  dragHandle.disabled && "hidden",
                )}
                data-testid={`song-section-grip-${column.index}`}
                role="button"
                {...dragHandle.listeners}
              >
                <GripVertical aria-hidden="true" className="size-3.5" />
              </span>
            )}
          </div>
          {(column.keyOverride !== null || column.tempoOverride !== null || column.meterOverride !== null || column.variants.length > 1) && (
            <div className="flex flex-wrap items-center gap-1 px-0.5">
              {column.keyOverride !== null && (
                <Badge className="h-5 px-1.5 text-[10px]" variant="outline">
                  {column.keyOverride}
                </Badge>
              )}
              {column.tempoOverride !== null && (
                <Badge className="h-5 px-1.5 text-[10px] tabular-nums" variant="outline">
                  {t("bootstrap.boardTempo", { bpm: column.tempoOverride })}
                </Badge>
              )}
              {column.meterOverride !== null && (
                <Badge className="h-5 px-1.5 text-[10px] tabular-nums" variant="outline">
                  {column.meterOverride}
                </Badge>
              )}
              {column.variants.length > 1
                && column.variants.map((variant) => {
                  const previewed = isPreview(variant);
                  const current = (column.variant ?? null) === variant;
                  const blocked = column.overriddenVariants.includes(column.variant) || column.overriddenVariants.includes(variant);

                  const chip = (
                    <Button
                      aria-label={t("bootstrap.boardVariantChip", { section: column.section, variant: variant ?? column.section })}
                      aria-pressed={current}
                      className={cn(
                        "h-6 rounded-md px-2 text-[11px] font-medium",
                        current && "border-primary/60 bg-primary/10 text-primary",
                        previewed && "border-primary bg-primary text-primary-foreground hover:bg-primary/90 hover:text-primary-foreground",
                      )}
                      disabled={locked || (previewed && blocked)}
                      size="sm"
                      type="button"
                      variant="outline"
                      onClick={() => (previewed ? onKeepVariant(column.index, variant) : onAuditionVariant(column.index, variant))}
                    >
                      {variant ?? column.section}
                    </Button>
                  );

                  const key = `${column.index}:${variant ?? "__base"}`;

                  if (!blocked) {
                    return <span key={key}>{chip}</span>;
                  }

                  return (
                    <TooltipProvider key={key} delayDuration={0}>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <span data-testid={`variant-keep-blocked-${key}`}>{chip}</span>
                        </TooltipTrigger>
                        <TooltipContent>{t("bootstrap.boardVariantKeepBlocked")}</TooltipContent>
                      </Tooltip>
                    </TooltipProvider>
                  );
                })}
            </div>
          )}
          {looped && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 bottom-0 flex animate-in items-end text-primary fade-in duration-150"
              data-testid={`song-loop-bracket-${column.index}`}
            >
              <span className={cn("w-[3px] bg-current", loopStart ? "h-2" : "h-[3px]")} />
              <span className="h-[3px] flex-1 bg-current" />
              <span className={cn("w-[3px] bg-current", loopEnd ? "h-2" : "h-[3px]")} />
            </div>
          )}
        </div>
      </ContextMenuTrigger>
      <ContextMenuContent className="w-52" data-testid={`song-section-menu-${column.index}`}>
        <ContextMenuItem disabled={locked || !canMoveLeft} onSelect={() => onMove(column.index, column.index - 1)}>
          <ChevronLeft aria-hidden="true" />
          {t("bootstrap.boardMoveEarlier")}
        </ContextMenuItem>
        <ContextMenuItem disabled={locked || !canMoveRight} onSelect={() => onMove(column.index, column.index + 1)}>
          <ChevronRight aria-hidden="true" />
          {t("bootstrap.boardMoveLater")}
        </ContextMenuItem>
        <ContextMenuItem disabled={locked} onSelect={() => onDuplicate(column)}>
          <Copy aria-hidden="true" />
          {t("bootstrap.boardDuplicate")}
        </ContextMenuItem>
        <ContextMenuSeparator />
        <ContextMenuItem disabled={locked} variant="destructive" onSelect={() => onRemove(column.index)}>
          <Trash2 aria-hidden="true" />
          {t("bootstrap.boardRemove")}
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );
});
