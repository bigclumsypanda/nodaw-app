import { CircleHelp, FoldVertical, StretchHorizontal, UnfoldVertical, ZoomIn, ZoomOut } from "lucide-react";
import { type CSSProperties, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { MidiPitch } from "@/Domain/Music/Theory/Models/MidiPitch";
import { ContextMenu, ContextMenuContent, ContextMenuLabel, ContextMenuRadioGroup, ContextMenuRadioItem, ContextMenuSeparator, ContextMenuTrigger } from "@/Views/Components/Ui/context-menu";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/Views/Components/Ui/tooltip";
import { useRollZoom } from "@/Views/Hooks/Song/useRollZoom";
import { cn } from "@/Views/Lib/Cn/cn";
import { DragFocus } from "@/Views/Lib/Drag/DragFocus";
import {
  CLIP_DRAWER_BLACK_KEY_PCS,
  CLIP_DRAWER_CONTROLLER_KEYS,
  CLIP_DRAWER_DEFAULT_VELOCITY,
  CLIP_DRAWER_INHERITED_ARTICULATION,
  CLIP_DRAWER_KEYS_COLUMN,
  CLIP_DRAWER_KEYS_WIDTH_CLASS,
  CLIP_DRAWER_PIXELS_PER_BAR,
} from "@/Views/Models/Song/Config/ClipDrawerConfig";
import { CLIP_ROLL_ZOOM } from "@/Views/Models/Song/Config/ClipRollZoomConfig";
import { ClipNoteEdits } from "@/Views/Models/Song/Models/ClipNoteEdits";
import type { ClipNote } from "@/Views/Models/Song/Types/ClipNote";
import type { ClipPianoRoll as ClipPianoRollData } from "@/Views/Models/Song/Types/ClipPianoRoll";
import type { TrackArticulations } from "@/Views/Models/Song/Types/TrackArticulations";
import { useEditLock } from "@/Views/Providers/EditLock/edit-lock-context";

export interface ClipPianoRollProps
{
  readonly model: ClipPianoRollData;
  readonly articulations?: TrackArticulations | null;
  readonly onNotes: (notes: readonly ClipNote[]) => void;
  readonly onPreviewNote?: (pitch: number, velocity: number) => void;
}

interface NoteDrag
{
  readonly id: string;
  readonly mode: "move" | "resize";
  readonly startX: number;
  readonly startY: number;
  readonly rect: DOMRect;
  readonly origin: ClipNote;
}

function noteStyle(note: ClipNote, model: ClipPianoRollData, span: number, rowHeight: number): CSSProperties
{
  return {
    left: `${(note.onsetTick / span) * 100}%`,
    width: `${Math.max((note.durationTicks / span) * 100, 0.75)}%`,
    top: (model.highMidi - note.midi) * rowHeight,
    height: rowHeight - 1,
  };
}

function sameNotes(current: readonly ClipNote[], previous: readonly ClipNote[]): boolean
{
  if (current.length !== previous.length) {
    return false;
  }

  return current.every((note, index) => {
    const other = previous[index];

    return other !== undefined
      && note.id === other.id
      && note.midi === other.midi
      && note.onsetTick === other.onsetTick
      && note.durationTicks === other.durationTicks
      && note.velocity === other.velocity
      && note.technique === other.technique;
  });
}

export function ClipPianoRoll({ model, onNotes, articulations = null, onPreviewNote }: ClipPianoRollProps)
{
  const { t } = useTranslation("home");
  const { locked } = useEditLock();
  const gridRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const headerRef = useRef<HTMLDivElement>(null);
  const footerRef = useRef<HTMLDivElement>(null);
  const centred = useRef<string | null>(null);
  const previewedPitch = useRef<number | null>(null);
  const localId = useRef(0);
  const suppressClick = useRef(false);
  const draftRef = useRef<readonly ClipNote[] | null>(null);
  const [draft, setDraft] = useState<readonly ClipNote[] | null>(null);
  const [drag, setDrag] = useState<NoteDrag | null>(null);
  const [menuNote, setMenuNote] = useState<ClipNote | null>(null);
  const notes = draft ?? model.notes;
  const span = Math.max(1, model.endTick - model.startTick);
  const rows = Array.from({ length: model.highMidi - model.lowMidi + 1 }, (_, index) => model.highMidi - index);
  const zoom = useRollZoom({ scroller: scrollRef, bars: model.bars });
  const rowHeight = zoom.rowHeight;
  const gridWidth = model.bars * (zoom.pixelsPerBar ?? CLIP_DRAWER_PIXELS_PER_BAR);
  const controllers = [...new Set(model.controls.map((control) => control.controller))];

  useLayoutEffect(() => {
    const scroller = scrollRef.current;
    const identity = `${model.startTick}:${model.endTick}:${model.lowMidi}:${model.highMidi}`;

    if (scroller === null || centred.current === identity) {
      return;
    }

    centred.current = identity;

    const pitches = model.notes.map((note) => note.midi);
    const middle = pitches.length === 0 ? (model.lowMidi + model.highMidi) / 2 : (Math.min(...pitches) + Math.max(...pitches)) / 2;

    const visible = scroller.clientHeight - (headerRef.current?.offsetHeight ?? 0) - (footerRef.current?.offsetHeight ?? 0);

    scroller.scrollTop = Math.max(0, (model.highMidi - middle + 0.5) * rowHeight - visible / 2);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [model]);

  useEffect(() => {
    draftRef.current = null;
    setDraft(null);
  }, [model]);

  useEffect(() => {
    if (drag === null) {
      return;
    }

    const onPointerMove = (event: PointerEvent): void => {
      const current = draftRef.current ?? model.notes;
      const deltaTicks = ((event.clientX - drag.startX) / Math.max(1, drag.rect.width)) * span;
      let next: readonly ClipNote[];

      if (drag.mode === "move") {
        const onset = Math.min(ClipNoteEdits.snap(drag.origin.onsetTick + deltaTicks, model.stepTicks), Math.max(0, span - model.stepTicks));
        const midi = drag.origin.midi - Math.round((event.clientY - drag.startY) / rowHeight);

        if (midi !== previewedPitch.current) {
          previewedPitch.current = midi;
          onPreviewNote?.(midi, drag.origin.velocity);
        }

        next = ClipNoteEdits.move(current, drag.id, onset, midi);
      } else {
        const duration = Math.max(model.stepTicks, ClipNoteEdits.snap(drag.origin.durationTicks + deltaTicks, model.stepTicks));

        next = ClipNoteEdits.resize(current, drag.id, duration);
      }

      draftRef.current = next;
      setDraft(next);
    };

    const onPointerUp = (): void => {
      const next = draftRef.current;

      if (next !== null && !locked && !sameNotes(next, model.notes)) {
        onNotes(next);
      }

      window.setTimeout(() => {
        suppressClick.current = false;
      }, 0);

      draftRef.current = null;
      setDraft(null);
      setDrag(null);
    };

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);

    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
    };
  }, [drag, locked, model.notes, model.stepTicks, onNotes, onPreviewNote, rowHeight, span]);

  const addNote = (event: ReactMouseEvent<HTMLDivElement>): void => {
    if (suppressClick.current || locked) {
      return;
    }

    if ((event.target as HTMLElement).closest("[data-note]") !== null) {
      return;
    }

    const rect = gridRef.current?.getBoundingClientRect();

    if (rect === undefined || rect.width <= 0 || rect.height <= 0) {
      return;
    }

    const rawTick = ((event.clientX - rect.left) / rect.width) * span;
    const onsetTick = Math.min(ClipNoteEdits.snap(rawTick, model.stepTicks), Math.max(0, span - model.stepTicks));
    const row = Math.floor((event.clientY - rect.top) / rowHeight);
    const midi = Math.max(0, Math.min(127, model.highMidi - row));

    localId.current += 1;
    onPreviewNote?.(midi, CLIP_DRAWER_DEFAULT_VELOCITY);

    onNotes(ClipNoteEdits.add(notes, { midi, onsetTick, durationTicks: model.stepTicks, velocity: CLIP_DRAWER_DEFAULT_VELOCITY, articulation: null, technique: null }, `local-${localId.current}`));
  };

  const beginDrag = (event: ReactPointerEvent, note: ClipNote, mode: "move" | "resize"): void => {
    const rect = gridRef.current?.getBoundingClientRect();

    if (rect === undefined || rect.width <= 0 || event.button !== 0) {
      return;
    }

    if (locked) {
      onPreviewNote?.(note.midi, note.velocity);

      return;
    }

    event.preventDefault();
    event.stopPropagation();
    suppressClick.current = true;

    if (mode === "move") {
      previewedPitch.current = note.midi;
      onPreviewNote?.(note.midi, note.velocity);
    }

    draftRef.current = notes;
    setDraft(notes);
    setDrag({ id: note.id, mode, startX: event.clientX, startY: event.clientY, rect, origin: note });
    DragFocus.follow(event.currentTarget, event);
  };

  const removeNote = (id: string): void => {
    if (!locked) {
      onNotes(ClipNoteEdits.remove(notes, id));
    }
  };

  const setTechnique = (note: ClipNote, value: string): void => {
    const technique = value === CLIP_DRAWER_INHERITED_ARTICULATION ? null : value;

    if (technique !== note.technique && !locked) {
      onNotes(ClipNoteEdits.setTechnique(notes, note.id, technique));
    }
  };

  const renderNote = (note: ClipNote): ReactNode => (
    <div
      key={note.id}
      aria-label={t("bootstrap.clipDrawerNote", { pitch: MidiPitch.toAbsolute(note.midi), velocity: note.velocity })}
      className={cn(
        "absolute flex cursor-grab items-center overflow-hidden rounded-sm border border-primary/80 bg-primary/85 px-1 text-[10px] font-medium text-primary-foreground shadow-sm transition-colors hover:bg-primary focus-visible:ring-2 focus-visible:ring-ring active:cursor-grabbing data-drag-active:bg-primary data-drag-active:ring-2 data-drag-active:ring-primary-foreground/60",
        locked && "cursor-default active:cursor-default",
      )}
      data-note="true"
      data-note-id={note.id}
      data-testid={`clip-note-${note.id}`}
      role="button"
      style={noteStyle(note, model, span, rowHeight)}
      tabIndex={0}
      onDoubleClick={() => removeNote(note.id)}
      onKeyDown={(event) => {
        if (event.key === "Delete" || event.key === "Backspace") {
          event.preventDefault();
          removeNote(note.id);
        }
      }}
      onPointerDown={(event) => beginDrag(event, note, "move")}
    >
      <span className="pointer-events-none truncate leading-none">{note.technique === null ? MidiPitch.toAbsolute(note.midi) : `${MidiPitch.toAbsolute(note.midi)} ${note.technique}`}</span>
      <span
        aria-label={t("bootstrap.clipDrawerResize")}
        className={cn("absolute inset-y-0 right-0 w-2 cursor-ew-resize hover:bg-primary-foreground/25 data-drag-active:bg-primary-foreground/45", locked && "hidden")}
        data-testid={`clip-note-resize-${note.id}`}
        role="button"
        onPointerDown={(event) => beginDrag(event, note, "resize")}
      />
    </div>
  );

  const openNoteMenu = (event: ReactMouseEvent): void => {
    const id = event.target instanceof Element ? event.target.closest("[data-note-id]")?.getAttribute("data-note-id") : null;
    const note = notes.find((candidate) => candidate.id === id);

    if (note === undefined) {
      event.preventDefault();

      return;
    }

    setMenuNote(note);
  };

  const withNoteMenu = (grid: ReactNode): ReactNode => {
    if (articulations === null) {
      return grid;
    }

    return (
      <ContextMenu>
        <ContextMenuTrigger asChild onContextMenu={openNoteMenu}>
          {grid}
        </ContextMenuTrigger>
        {menuNote !== null && (
          <ContextMenuContent data-testid={`clip-note-menu-${menuNote.id}`}>
            <ContextMenuLabel className="text-xs">{t("bootstrap.clipDrawerNoteArticulation")}</ContextMenuLabel>
            <ContextMenuSeparator />
            <ContextMenuRadioGroup value={menuNote.technique ?? CLIP_DRAWER_INHERITED_ARTICULATION} onValueChange={(value) => setTechnique(menuNote, value)}>
              <ContextMenuRadioItem className="text-xs" disabled={locked} value={CLIP_DRAWER_INHERITED_ARTICULATION}>
                {t("bootstrap.clipDrawerNoteArticulationClip", { name: model.clipArticulation ?? articulations.trackDefault })}
              </ContextMenuRadioItem>
              {articulations.names.map((name) => <ContextMenuRadioItem key={name} className="text-xs" disabled={locked} value={name}>{name}</ContextMenuRadioItem>)}
            </ContextMenuRadioGroup>
          </ContextMenuContent>
        )}
      </ContextMenu>
    );
  };

  const controllerLabel = (controller: number): string => {
    const key = CLIP_DRAWER_CONTROLLER_KEYS[controller];

    if (key === undefined) {
      return t("bootstrap.clipDrawerCcGeneric", { cc: controller });
    }

    return t(key);
  };

  const beatTicks = model.stepTicks * 4;
  const beatLines = Array.from({ length: Math.max(0, Math.floor(span / beatTicks)) }, (_, index) => index * beatTicks).filter((tick) => tick % model.barTicks !== 0);
  const percentOf = (tick: number): string => `${(tick / span) * 100}%`;

  const keyRow = (midi: number): ReactNode => {
    const pc = MidiPitch.pc(midi);
    const inScale = model.scalePcs.includes(pc);
    const tonic = pc === model.tonicPc;
    const blackKey = CLIP_DRAWER_BLACK_KEY_PCS.includes(pc);
    const named = pc === 0 || tonic || (!blackKey && rowHeight >= 14);

    return (
      <div
        key={midi}
        className={cn(
          "relative flex cursor-pointer items-center justify-end border-b pr-1.5 hover:bg-accent",
          blackKey ? "border-lane-grid bg-card" : "border-foreground/10 bg-background",
          pc === 0 && "border-b-foreground/25",
        )}
        data-in-scale={inScale ? "true" : "false"}
        data-testid={`clip-scale-row-${midi}`}
        data-tonic={tonic ? "true" : "false"}
        style={{ height: rowHeight }}
        title={MidiPitch.toAbsolute(midi)}
        onPointerDown={() => onPreviewNote?.(midi, CLIP_DRAWER_DEFAULT_VELOCITY)}
      >
        {blackKey && <span aria-hidden="true" className="absolute inset-y-px left-0 w-3/5 rounded-r-sm bg-foreground/80" />}
        {inScale && <span aria-hidden="true" className={cn("absolute inset-y-0.5 right-0 w-1 rounded-l-sm", tonic ? "bg-primary" : "bg-primary/35")} />}
        {named && (
          <span className={cn("relative pr-1 text-[10px] leading-none tabular-nums text-foreground/60", pc === 0 && "font-semibold text-foreground", tonic && "font-semibold text-primary")}>
            {MidiPitch.toAbsolute(midi)}
          </span>
        )}
      </div>
    );
  };

  const zoomButton = (label: string, Icon: typeof ZoomIn, onClick: () => void, disabled = false): ReactNode => (
    <button
      aria-label={label}
      className="grid size-6 place-items-center rounded text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:opacity-40"
      disabled={disabled}
      title={label}
      type="button"
      onClick={onClick}
    >
      <Icon aria-hidden="true" className="size-3.5" />
    </button>
  );

  return (
    <div className="relative flex min-h-0 flex-1 flex-col" data-testid="clip-piano-roll">
      <div className="absolute top-0.5 right-4 z-40 flex items-center gap-0.5 rounded-md border bg-card/95 px-0.5 shadow-sm" data-testid="clip-roll-zoom">
        {zoomButton(t("bootstrap.clipRollZoomOut"), ZoomOut, () => zoom.zoomWidth(1 / CLIP_ROLL_ZOOM.step))}
        {zoomButton(t("bootstrap.clipRollZoomIn"), ZoomIn, () => zoom.zoomWidth(CLIP_ROLL_ZOOM.step))}
        {zoomButton(t("bootstrap.clipRollFit"), StretchHorizontal, zoom.fit, zoom.pixelsPerBar === null)}
        <span aria-hidden="true" className="mx-0.5 h-4 w-px bg-border" />
        {zoomButton(t("bootstrap.clipRollRowsSmaller"), FoldVertical, () => zoom.zoomHeight(1 / CLIP_ROLL_ZOOM.step), rowHeight <= CLIP_ROLL_ZOOM.minRowHeight)}
        {zoomButton(t("bootstrap.clipRollRowsTaller"), UnfoldVertical, () => zoom.zoomHeight(CLIP_ROLL_ZOOM.step), rowHeight >= CLIP_ROLL_ZOOM.maxRowHeight)}
        <span aria-hidden="true" className="mx-0.5 h-4 w-px bg-border" />
        <TooltipProvider delayDuration={200}>
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                aria-label={t("bootstrap.clipDrawerHelp")}
                className="grid size-6 place-items-center rounded text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                type="button"
              >
                <CircleHelp aria-hidden="true" className="size-3.5" />
              </button>
            </TooltipTrigger>
            <TooltipContent className="max-w-72" side="bottom">
              <p>{t("bootstrap.clipDrawerHint")}</p>
              <p>{t("bootstrap.clipRollZoomHint")}</p>
              {articulations !== null && <p>{t("bootstrap.clipDrawerArticulationHint")}</p>}
            </TooltipContent>
          </Tooltip>
        </TooltipProvider>
      </div>
      <div ref={scrollRef} className="relative min-h-0 flex-1 overflow-auto rounded-lg border bg-lane" data-testid="clip-piano-scroll">
        <div
          className={cn("relative flex flex-col", zoom.pixelsPerBar === null && "w-full")}
          style={zoom.pixelsPerBar === null ? { minWidth: `calc(${CLIP_DRAWER_KEYS_COLUMN} + ${gridWidth}px)` } : { width: `calc(${CLIP_DRAWER_KEYS_COLUMN} + ${gridWidth}px)` }}
        >
          <div ref={headerRef} className="sticky top-0 z-20 flex h-7 shrink-0 border-b bg-card">
            <div className={cn("sticky left-0 z-30 flex shrink-0 items-center gap-1 border-r bg-card pr-1 pl-1.5", CLIP_DRAWER_KEYS_WIDTH_CLASS)}>
              <span className="min-w-0 flex-1 truncate text-[11px] font-medium text-foreground/80" data-testid="clip-key" title={t("bootstrap.clipDrawerKey", { key: model.keyLabel })}>
                {model.keyLabel}
              </span>
            </div>
            <div className="relative flex min-w-0 flex-1" data-testid="clip-chord-lane">
              {model.chords.map((bar) => (
                <div
                  key={bar.index}
                  className="flex min-w-0 flex-1 items-center gap-1.5 border-l px-1.5 first:border-l-0"
                  data-testid={`clip-chord-bar-${bar.index}`}
                >
                  <span className="text-[10px] text-muted-foreground tabular-nums">{bar.index + 1}</span>
                  {bar.symbol !== "" && <span className="truncate rounded-sm bg-accent px-1.5 text-[11px] font-medium text-accent-foreground">{bar.symbol}</span>}
                </div>
              ))}
            </div>
          </div>
          <div className="flex">
            <div className={cn("sticky left-0 z-10 shrink-0 border-r bg-card", CLIP_DRAWER_KEYS_WIDTH_CLASS)}>{rows.map(keyRow)}</div>
            <div className="min-w-0 flex-1">
              {withNoteMenu(
                <div
                  className={cn("relative cursor-crosshair overflow-hidden", locked && "cursor-default")}
                  data-roll-grid="true"
                  data-testid="clip-piano-grid"
                  ref={gridRef}
                  style={{ height: rows.length * rowHeight }}
                  onClick={addNote}
                >
                  {rows.map((midi) => {
                    const pc = MidiPitch.pc(midi);
                    const inScale = model.scalePcs.includes(pc);
                    const blackKey = CLIP_DRAWER_BLACK_KEY_PCS.includes(pc);

                    return (
                      <div
                        key={midi}
                        className={cn(
                          "border-b border-lane-grid",
                          blackKey && "bg-muted/45",
                          inScale && "bg-primary/[0.04]",
                          pc === model.tonicPc && "bg-primary/10",
                          pc === 0 && "border-b-foreground/15",
                        )}
                        style={{ height: rowHeight }}
                      />
                    );
                  })}
                  {beatLines.map((tick) => (
                    <div
                      key={`beat-${tick}`}
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-y-0 border-l border-lane-grid"
                      style={{ left: percentOf(tick) }}
                    />
                  ))}
                  {model.chords.map((bar) => (
                    <div key={bar.index} aria-hidden="true" className="pointer-events-none absolute inset-y-0 border-l border-foreground/20" style={{ left: percentOf(bar.index * model.barTicks) }} />
                  ))}
                  {notes.map((note) => renderNote(note))}
                </div>,
              )}
            </div>
          </div>
          <div ref={footerRef} className="sticky bottom-0 z-20 mt-auto flex flex-col border-t bg-card">
            <div className="flex h-12">
              <div className={cn("sticky left-0 z-30 shrink-0 border-r bg-card px-1.5 pt-1 text-[10px] text-muted-foreground", CLIP_DRAWER_KEYS_WIDTH_CLASS)}>{t("bootstrap.clipDrawerVelocity")}</div>
              <div className="relative min-w-0 flex-1" data-testid="clip-velocity-lane">
                {notes.map((note) => (
                  <div
                    key={note.id}
                    className="absolute bottom-0 w-1.5 rounded-t-sm bg-primary/70"
                    data-testid={`clip-velocity-${note.id}`}
                    style={{ left: percentOf(note.onsetTick), height: `${(note.velocity / 127) * 100}%` }}
                  />
                ))}
              </div>
            </div>
            {controllers.map((controller) => (
              <div key={controller} className="flex h-8 border-t" data-testid="clip-cc-lane">
                <div className={cn("sticky left-0 z-30 shrink-0 truncate border-r bg-card px-1.5 pt-1 text-[10px] text-muted-foreground", CLIP_DRAWER_KEYS_WIDTH_CLASS)}>
                  {controllerLabel(controller)}
                </div>
                <div className="relative min-w-0 flex-1">
                  {model.controls
                    .filter((control) => control.controller === controller)
                    .map((control) => (
                      <div
                        key={control.id}
                        className="absolute bottom-0 w-1 rounded-t-sm bg-chart-4"
                        style={{ left: percentOf(control.onsetTick), height: `${(control.value / 127) * 100}%` }}
                      />
                    ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
