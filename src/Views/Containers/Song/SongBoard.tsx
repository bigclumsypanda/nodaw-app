import { AudioLines, ChartSpline, Maximize2, Minus, Plus } from "lucide-react";
import { Fragment, memo, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import type { PlaybackFormPart } from "@/Application/Audio/Interfaces/PlaybackFormPart";
import type { RenderPlanWarning } from "@/Application/Audio/Interfaces/RenderPlanWarning";
import type { TrackMixState } from "@/Application/Audio/Interfaces/TrackMixState";
import type { PerformedScore } from "@/Domain/Music/Expansion/Types/PerformedTypes";
import type { ScoreCommand } from "@/Domain/Transactions/Types/ScoreCommand";
import { Button } from "@/Views/Components/Ui/button";
import { useStableCallback } from "@/Views/Hooks/App/useStableCallback";
import { usePluginLaneStart } from "@/Views/Hooks/Song/usePluginLaneStart";
import { usePluginParamLookup } from "@/Views/Hooks/Song/usePluginParamLookup";
import { useSongBoardZoom } from "@/Views/Hooks/Song/useSongBoardZoom";
import { useSongScrub } from "@/Views/Hooks/Song/useSongScrub";
import { cn } from "@/Views/Lib/Cn/cn";
import { SONG_BOARD_TRACK_HEADER_WIDTH, SONG_BOARD_ZOOM_FACTOR } from "@/Views/Models/Song/Config/SongBoardZoomConfig";
import type { SongDragHandle } from "@/Views/Models/Song/Interfaces/SongDragHandle";
import type { PlaybackTelemetryStore } from "@/Views/Models/Song/Models/PlaybackTelemetryStore";
import { SongAutomationLanes } from "@/Views/Models/Song/Models/SongAutomationLanes";
import { SongBoardModel } from "@/Views/Models/Song/Models/SongBoardModel";
import { SongBoardZoom } from "@/Views/Models/Song/Models/SongBoardZoom";
import type { SongEffectsFocus } from "@/Views/Models/Song/Models/SongEffectsFocus";
import { SongScoreCache } from "@/Views/Models/Song/Models/SongScoreCache";
import { SongSelectionChanges } from "@/Views/Models/Song/Models/SongSelectionChanges";
import { TrackSoundWarnings } from "@/Views/Models/Song/Models/TrackSoundWarnings";
import type { ClipSelection } from "@/Views/Models/Song/Types/ClipSelection";
import type { SongBoardColumn } from "@/Views/Models/Song/Types/SongBoardColumn";
import type { SongBoardRow } from "@/Views/Models/Song/Types/SongBoardRow";
import type { SongPartClickMode } from "@/Views/Models/Song/Types/SongPartClickMode";
import type { SongPartRef, SongSelection } from "@/Views/Models/Song/Types/SongSelection";

import { SongAddTrack } from "./SongAddTrack";
import { SongAutomationRow } from "./SongAutomationRow";
import { SongBoardCellView } from "./SongBoardCellView";
import { SongBoardTrackGroup } from "./SongBoardTrackGroup";
import { SongClipMenu } from "./SongClipMenu";
import { SongPlayhead } from "./SongPlayhead";
import { SongSectionHeader } from "./SongSectionHeader";
import { SongSeekRuler } from "./SongSeekRuler";
import { SongSortableItem } from "./SongSortableItem";
import { SongSortableList } from "./SongSortableList";
import { SongTrackHeader } from "./SongTrackHeader";

export interface SongBoardProps
{
  readonly score: string;
  readonly parts: readonly PlaybackFormPart[];
  readonly performed: PerformedScore | null;
  readonly telemetry: PlaybackTelemetryStore;
  readonly selection: SongSelection;
  readonly loop: { readonly start: number; readonly end: number } | null;
  readonly trackOrder: readonly string[];
  readonly trackMix: (track: string) => TrackMixState;
  readonly warnings?: readonly RenderPlanWarning[];
  readonly songKey: string;
  readonly onSeek: (frame: number) => void;
  readonly onSelectPart: (part: SongPartRef, mode: SongPartClickMode) => void;
  readonly onSelectTrack: (track: string) => void;
  readonly onSelectCell: (cell: ClipSelection, column?: SongBoardColumn) => void;
  readonly onAuditionVariant: (columnIndex: number, variant: string | null) => void;
  readonly onKeepVariant: (columnIndex: number, variant: string | null) => void;
  readonly onToggleMute: (track: string, muted: boolean) => void;
  readonly onToggleSolo: (track: string, solo: boolean) => void;
  readonly onSetLevel: (track: string, level: number) => void;
  readonly onMoveFormEntry: (from: number, to: number) => void;
  readonly onDuplicateFormEntry: (column: SongBoardColumn) => void;
  readonly onRemoveFormEntry: (index: number) => void;
  readonly onMoveTrack: (from: number, to: number) => void;
  readonly onMoveLayer: (from: number, to: number) => void;
  readonly onAddLayer: (track: string) => void;
  readonly onRemoveLayer: (name: string) => void;
  readonly onRemoveTrack: (track: string) => void;
  readonly onDuplicateTrack: (track: string) => void;
  readonly onPreviewLevel?: (track: string, deltaDb: number | null) => void;
  readonly onExportTrack?: (track: string) => void;
  readonly onClearClips: (track: string) => void;
  readonly onRemoveClip: (clip: ClipSelection) => void;
  readonly onReorderTracks: (order: readonly string[]) => void;
  readonly onShowSound: (track: string) => void;
  readonly onAddTrack: (role: string) => void;
  readonly onClearSelection: () => void;
  readonly onAutomation: (commands: readonly ScoreCommand[]) => void;
  readonly effectsFocus: SongEffectsFocus;
  readonly onEffects: (commands: readonly ScoreCommand[]) => void;
  readonly dropping?: boolean;
  readonly compact?: boolean;
}

function partRef(column: SongBoardColumn): SongPartRef
{
  return { section: column.section, occurrence: column.occurrence, variant: column.variant };
}

const NO_WARNINGS: readonly RenderPlanWarning[] = [];

export const SongBoard = memo(function SongBoard({
  score,
  parts,
  performed,
  telemetry,
  selection,
  loop,
  trackOrder,
  trackMix,
  warnings = NO_WARNINGS,
  songKey,
  onSeek,
  onSelectPart,
  onSelectTrack,
  onSelectCell,
  onAuditionVariant,
  onKeepVariant,
  onToggleMute,
  onToggleSolo,
  onSetLevel,
  onMoveFormEntry,
  onDuplicateFormEntry,
  onRemoveFormEntry,
  onMoveTrack,
  onMoveLayer,
  onAddLayer,
  onRemoveLayer,
  onRemoveTrack,
  onDuplicateTrack,
  onExportTrack,
  onPreviewLevel,
  onClearClips,
  onRemoveClip,
  onShowSound,
  onAddTrack,
  onReorderTracks,
  onClearSelection,
  onAutomation,
  effectsFocus,
  onEffects,
  dropping = false,
  compact = false,
}: SongBoardProps) {
  const { t } = useTranslation("home");
  const parsed = useMemo(() => SongScoreCache.parse(score), [score]);
  const data = useMemo(() => SongBoardModel.build(parsed, performed), [parsed, performed]);
  const soundWarnings = useMemo(() => TrackSoundWarnings.of(warnings), [warnings]);
  const pluginParams = usePluginParamLookup(parsed);
  const laneStart = usePluginLaneStart();

  const automationLanes = useMemo(() => new Map(data.groups.flatMap((group) => group.rows).map((row) => [row.id, SongAutomationLanes.lanes(parsed, row.id, data.columns, pluginParams)])), [
    parsed,
    data,
    pluginParams,
  ]);

  const mixLanes = useMemo(() => SongAutomationLanes.mixOwners(parsed).map((owner) => ({ owner, lanes: SongAutomationLanes.lanes(parsed, owner, data.columns, pluginParams) })), [
    parsed,
    data,
    pluginParams,
  ]);

  const mixLaneCount = mixLanes.reduce((sum, { lanes }) => sum + lanes.length, 0);
  const empty = data.columns.length === 0 || data.groups.length === 0;
  const boardRef = useRef<HTMLDivElement>(null);
  const [scroller, setScroller] = useState<HTMLDivElement | null>(null);

  const attachBoard = useCallback((element: HTMLDivElement | null) => {
    boardRef.current = element;
    setScroller(element);
  }, []);

  const contentRef = useRef<HTMLDivElement>(null);
  const bars = useMemo(() => data.columns.map((column) => column.bars), [data.columns]);
  const zoom = useSongBoardZoom({ scroller, bars, songKey });
  const { pixelsPerBar, widths } = zoom;
  const sectionIds = useMemo(() => data.columns.map((column) => `section-${column.index}`), [data.columns]);
  const totalWidth = SongBoardZoom.contentWidth(widths);

  useEffect(() => {
    effectsFocus.close();
  }, [effectsFocus, songKey]);

  useEffect(() => {
    const container = boardRef.current;
    const selectedTrack = selection.track;

    if (container === null || selectedTrack === null) {
      return;
    }

    const reveal = (): void => {
      container.querySelector<HTMLElement>(`[data-testid="song-track-${selectedTrack}"]`)?.scrollIntoView({ block: "nearest" });
    };

    reveal();

    if (typeof ResizeObserver === "undefined") {
      return;
    }

    const observer = new ResizeObserver(reveal);

    observer.observe(container);

    return () => observer.disconnect();
  }, [selection.track]);

  const stable = {
    onAddLayer: useStableCallback(onAddLayer),
    onClearClips: useStableCallback(onClearClips),
    onRemoveLayer: useStableCallback(onRemoveLayer),
    onRemoveTrack: useStableCallback(onRemoveTrack),
    onDuplicateTrack: useStableCallback(onDuplicateTrack),
    onExportTrack: useStableCallback((track: string) => onExportTrack?.(track)),
    onSelectTrack: useStableCallback(onSelectTrack),
    onSetLevel: useStableCallback(onSetLevel),
    onPreviewLevel: useStableCallback((track: string, deltaDb: number | null) => onPreviewLevel?.(track, deltaDb)),
    onToggleMute: useStableCallback(onToggleMute),
    onToggleSolo: useStableCallback(onToggleSolo),
    onSelectCell: useStableCallback((selection: ClipSelection, column?: SongBoardColumn) => onSelectCell(selection, column)),
    onSelectPart: useStableCallback((column: SongBoardColumn, mode: SongPartClickMode) => onSelectPart(partRef(column), mode)),
    onShowSound: useStableCallback(onShowSound),
    onEffects: useStableCallback(onEffects),
    onAutomation: useStableCallback(onAutomation),
    onAutomate: useStableCallback((track: string, target: string) => {
      const first = data.columns[0];

      if (first === undefined) {
        return;
      }

      if (!SongAutomationLanes.isPluginParam(target)) {
        onAutomation(SongAutomationLanes.addLane(parsed, track, target, first, pluginParams));

        return;
      }

      void laneStart(parsed, track, target).then((start) => onAutomation(SongAutomationLanes.addLane(parsed, track, target, first, SongAutomationLanes.startingAt(pluginParams, start))));
    }),
    onMoveRow: useStableCallback((track: string, direction: -1 | 1) => {
      const row = data.groups.flatMap((group) => group.rows).find((candidate) => candidate.id === track);

      if (row !== undefined) {
        moveRow(row, direction);
      }
    }),
  };

  const loopedIndices = useMemo(() => {
    if (loop === null) {
      return [];
    }

    return parts.map((part, index) => (part.startFrame < loop.end && part.endFrame > loop.start ? index : -1)).filter((index) => index >= 0);
  }, [loop, parts]);

  const scrub = useSongScrub({ contentRef, parts, widths, telemetry, onSeek });

  const moveRow = useCallback((row: SongBoardRow, direction: -1 | 1): void => {
    if (row.layer) {
      const siblings = parsed.layers.filter((layer) => layer.parent === row.parent);
      const local = siblings.findIndex((layer) => layer.name === row.id);
      const target = siblings[local + direction];

      if (target === undefined) {
        return;
      }

      onMoveLayer(parsed.layers.findIndex((layer) => layer.name === row.id), parsed.layers.findIndex((layer) => layer.name === target.name));

      return;
    }

    const from = parsed.tracks.findIndex((track) => track.name === row.id);
    const to = from + direction;

    if (from === -1 || to < 0 || to >= parsed.tracks.length) {
      return;
    }

    onMoveTrack(from, to);
  }, [onMoveLayer, onMoveTrack, parsed.layers, parsed.tracks]);

  const canMoveRow = (row: SongBoardRow, direction: -1 | 1): boolean => {
    if (row.layer) {
      const siblings = parsed.layers.filter((layer) => layer.parent === row.parent);
      const local = siblings.findIndex((layer) => layer.name === row.id);

      return siblings[local + direction] !== undefined;
    }

    const index = parsed.tracks.findIndex((track) => track.name === row.id);
    const target = index + direction;

    return index !== -1 && target >= 0 && target < parsed.tracks.length;
  };

  const partSelected = (column: SongBoardColumn): boolean => selection.parts.some((part) => SongSelectionChanges.samePart(part, partRef(column)));

  const cellSelected = (cell: ClipSelection): boolean =>
    selection.cell !== null
    && selection.cell.track === cell.track
    && selection.cell.section === cell.section
    && selection.cell.occurrence === cell.occurrence
    && selection.cell.variant === cell.variant;

  const moveTrack = (track: string, target: string): void => {
    const from = parsed.tracks.findIndex((candidate) => candidate.name === track);
    const to = parsed.tracks.findIndex((candidate) => candidate.name === target);

    if (from !== -1 && to !== -1) {
      onMoveTrack(from, to);
    }
  };

  const anySolo = data.groups.some((group) => group.rows.some((row) => trackMix(row.id).solo));

  const reorderGroups = (from: number, to: number): void => {
    const roles = data.groups.map((group) => group.role);
    const [moved] = roles.splice(from, 1);

    if (moved === undefined) {
      return;
    }

    roles.splice(to, 0, moved);

    const order = roles.flatMap((role) => parsed.tracks.filter((track) => track.role === role).map((track) => track.name));

    onReorderTracks([...order, ...parsed.tracks.map((track) => track.name).filter((name) => !order.includes(name))]);
  };

  const renderRow = (row: SongBoardRow, handle: SongDragHandle | undefined): ReactNode => {
    const mix = trackMix(row.id);
    const silent = mix.mute || (anySolo && !mix.solo);

    return (
      <Fragment key={row.id}>
        <div className={cn("flex border-b border-lane-grid", silent && "[&>button]:opacity-45")}>
          <SongTrackHeader
            canAddLayer={!row.layer}
            canMoveDown={canMoveRow(row, 1)}
            canMoveUp={canMoveRow(row, -1)}
            meterSlot={trackOrder.indexOf(row.id)}
            muted={mix.mute}
            row={row}
            score={parsed}
            selected={selection.track === row.id}
            soloed={mix.solo}
            soloedOut={anySolo && !mix.solo}
            soundWarning={soundWarnings.get(row.id) ?? null}
            telemetry={telemetry}
            {...(handle === undefined ? {} : { dragHandle: handle })}
            onAddLayer={stable.onAddLayer}
            onClearClips={stable.onClearClips}
            onMove={stable.onMoveRow}
            onRemoveLayer={stable.onRemoveLayer}
            onRemoveTrack={stable.onRemoveTrack}
            onDuplicateTrack={stable.onDuplicateTrack}
            onExportTrack={onExportTrack === undefined ? undefined : stable.onExportTrack}
            onAutomate={stable.onAutomate}
            onSelect={stable.onSelectTrack}
            onSetLevel={stable.onSetLevel}
            onPreviewLevel={stable.onPreviewLevel}
            onToggleMute={stable.onToggleMute}
            onToggleSolo={stable.onToggleSolo}
            onShowSound={stable.onShowSound}
            effectsFocus={effectsFocus}
            onEffects={stable.onEffects}
            compact={compact}
          />
          {row.cells.map((cell, index) => {
            const column = data.columns[index];

            if (column === undefined) {
              return null;
            }

            return (
              <SongBoardCellView
                key={column.index}
                cell={cell}
                column={column}
                row={row}
                selected={cellSelected(cell.selection)}
                clipSelected={cell.piece !== null && cellSelected(cell.piece.selection)}
                compact={compact}
                width={widths[index] ?? 0}
                onSelect={stable.onSelectCell}
              />
            );
          })}
        </div>
        {!compact
          && (automationLanes.get(row.id) ?? []).map((lane) => (
            <SongAutomationRow key={lane.target} columns={data.columns} lane={lane} score={parsed} track={row.id} widths={widths} onCommands={stable.onAutomation} />
          ))}
      </Fragment>
    );
  };

  const addSection = selection.part?.section ?? null;

  if (empty) {
    return (
      <div className="flex flex-1 items-center justify-center p-8" data-testid="song-board-empty">
        <div className="flex max-w-sm flex-col items-center gap-3 text-center">
          <span aria-hidden="true" className="flex size-12 items-center justify-center rounded-lg bg-accent text-accent-foreground">
            <AudioLines className="size-6" />
          </span>
          <p className="text-sm text-muted-foreground">{t("bootstrap.outlineEmpty")}</p>
          <SongAddTrack audio={data.columns.length > 0} section={addSection} onAddInstrument={onAddTrack} />
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="song-board">
      <div
        aria-label={t("bootstrap.board")}
        className={cn("group/board min-h-0 flex-1 overflow-auto bg-lane transition-shadow", dropping && "ring-2 ring-primary/60 ring-inset")}
        data-file-drop="board"
        data-testid="song-board-scroll"
        ref={attachBoard}
        onClick={(event) => {
          if (event.target === boardRef.current) {
            onClearSelection();
          }
        }}
      >
        {/* Own compositing layer: without it WebKitGTK repaints every clip for each playhead or meter move. */}
        <SongClipMenu onOpen={stable.onSelectCell} onRemove={onRemoveClip}>
          <div className="relative will-change-transform" ref={contentRef} style={{ minWidth: `${totalWidth}px` }}>
            <div className="sticky top-0 z-20 border-b bg-card/95 backdrop-blur-sm">
              <SongSeekRuler bars={bars} endFrame={parts[parts.length - 1]?.endFrame ?? 0} frameFor={scrub.frameFor} handlers={scrub.handlers} telemetry={telemetry} widths={widths} />
              <div className="flex">
                <div style={{ width: SONG_BOARD_TRACK_HEADER_WIDTH }} className="sticky left-0 z-30 flex shrink-0 items-center gap-1 border-r bg-card px-2">
                  <Button
                    aria-pressed={zoom.fitMode}
                    className={cn("h-7 px-2 text-xs", zoom.fitMode && "bg-accent text-accent-foreground")}
                    size="sm"
                    type="button"
                    variant="ghost"
                    onClick={zoom.fit}
                  >
                    <Maximize2 aria-hidden="true" className="size-3.5" />
                    {t("bootstrap.boardFit")}
                  </Button>
                  <div className="ml-auto flex items-center rounded-md border">
                    <Button
                      aria-label={t("bootstrap.boardZoomOut")}
                      className="size-7 rounded-r-none"
                      size="icon"
                      type="button"
                      variant="ghost"
                      onClick={() => zoom.zoom(1 / SONG_BOARD_ZOOM_FACTOR)}
                    >
                      <Minus aria-hidden="true" />
                    </Button>
                    <span className="w-16 text-center text-[11px] text-muted-foreground tabular-nums" data-testid="song-board-zoom">
                      {t("bootstrap.boardPixelsPerBar", { value: pixelsPerBar })}
                    </span>
                    <Button
                      aria-label={t("bootstrap.boardZoomIn")}
                      className="size-7 rounded-l-none"
                      size="icon"
                      type="button"
                      variant="ghost"
                      onClick={() => zoom.zoom(SONG_BOARD_ZOOM_FACTOR)}
                    >
                      <Plus aria-hidden="true" />
                    </Button>
                  </div>
                </div>
                <SongSortableList axis="x" className="flex" ids={sectionIds} onMove={onMoveFormEntry}>
                  {data.columns.map((column) => (
                    <SongSortableItem key={column.index} className="shrink-0 bg-card" id={sectionIds[column.index] ?? ""}>
                      {(handle) => (
                        <SongSectionHeader
                          key={column.index}
                          dragHandle={handle}
                          canMoveLeft={column.index > 0}
                          canMoveRight={column.index < data.columns.length - 1}
                          column={column}
                          loopEnd={loopedIndices[loopedIndices.length - 1] === column.index}
                          loopStart={loopedIndices[0] === column.index}
                          looped={loopedIndices.includes(column.index)}
                          previewVariant={selection.previewVariant}
                          selected={partSelected(column)}
                          width={widths[column.index] ?? 0}
                          onAuditionVariant={onAuditionVariant}
                          onDuplicate={onDuplicateFormEntry}
                          onKeepVariant={onKeepVariant}
                          onMove={onMoveFormEntry}
                          onRemove={onRemoveFormEntry}
                          onSelect={stable.onSelectPart}
                        />
                      )}
                    </SongSortableItem>
                  ))}
                </SongSortableList>
              </div>
            </div>
            <SongSortableList axis="y" ids={data.groups.map((group) => `group:${group.role}`)} onMove={reorderGroups}>
              {data.groups.map((group) => (
                <SongSortableItem key={group.role} className="bg-lane" id={`group:${group.role}`}>
                  {(handle) => <SongBoardTrackGroup dragHandle={handle} group={group} renderRow={renderRow} onMoveTrack={moveTrack} />}
                </SongSortableItem>
              ))}
            </SongSortableList>
            <div className="flex h-9 items-center border-b bg-lane">
              <div className="sticky left-0 z-10 flex items-center gap-2 px-2" style={{ width: SONG_BOARD_TRACK_HEADER_WIDTH }}>
                <SongAddTrack audio section={addSection} onAddInstrument={onAddTrack} />
                {compact && mixLaneCount > 0 && (
                  <span
                    className="ml-auto flex h-5 shrink-0 items-center gap-1 rounded bg-muted px-1.5 text-[11px] font-medium text-muted-foreground tabular-nums"
                    data-testid="song-board-compact-mix-automation"
                    title={t("bootstrap.boardCompactMixAutomation", { count: mixLaneCount })}
                  >
                    <ChartSpline aria-hidden="true" className="size-3" />
                    {t("bootstrap.boardCompactMixAutomation", { count: mixLaneCount })}
                  </span>
                )}
              </div>
            </div>
            {!compact && mixLanes.length > 0 && (
              <div className="bg-lane" data-testid="song-board-mix-automation">
                {mixLanes.flatMap(({ owner, lanes }) =>
                  lanes.map((lane) => (
                    <SongAutomationRow key={`${owner}:${lane.target}`} columns={data.columns} lane={lane} score={parsed} track={owner} widths={widths} onCommands={stable.onAutomation} />
                  ))
                )}
              </div>
            )}
            <SongPlayhead frameFor={scrub.frameFor} handlers={scrub.handlers} parts={parts} scroller={boardRef} scrubbing={scrub.scrubbing} telemetry={telemetry} widths={widths} />
          </div>
        </SongClipMenu>
      </div>
    </div>
  );
});
