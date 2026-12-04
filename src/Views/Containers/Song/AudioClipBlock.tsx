import { type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { VoiceContour } from "@/Views/Components/App/VoiceContour";
import { useAudioClipWave } from "@/Views/Hooks/Song/useAudioClipWave";
import { cn } from "@/Views/Lib/Cn/cn";
import { DragFocus } from "@/Views/Lib/Drag/DragFocus";
import { FineDrag } from "@/Views/Lib/Drag/FineDrag";
import { AUDIO_CLIP_DRAG } from "@/Views/Models/Song/Config/AudioClipDragConfig";
import type { AudioClipDragLimits } from "@/Views/Models/Song/Interfaces/AudioClipDragLimits";
import { AudioClipCut } from "@/Views/Models/Song/Models/AudioClipCut";
import { AudioClipDrag } from "@/Views/Models/Song/Models/AudioClipDrag";
import { AudioClipDragReadout } from "@/Views/Models/Song/Models/AudioClipDragReadout";
import { AudioClipPieceLayout } from "@/Views/Models/Song/Models/AudioClipPieceLayout";
import { AudioClipPlayedPitch } from "@/Views/Models/Song/Models/AudioClipPlayedPitch";
import { SongScoreCache } from "@/Views/Models/Song/Models/SongScoreCache";
import type { AudioClipDragMode } from "@/Views/Models/Song/Types/AudioClipDragMode";
import type { ClipSelection } from "@/Views/Models/Song/Types/ClipSelection";
import type { SongAudioPiece } from "@/Views/Models/Song/Types/SongAudioPiece";
import type { SongBoardColumn } from "@/Views/Models/Song/Types/SongBoardColumn";
import type { SongRoleTone } from "@/Views/Models/Song/Types/SongRoleTone";
import { useAudioTool } from "@/Views/Providers/AudioTool/audio-tool-context";
import { useEditLock } from "@/Views/Providers/EditLock/edit-lock-context";
import { useTakeClips } from "@/Views/Providers/TakeClips/take-clips-context";

import { AudioClipCutLine, AudioClipFade, AudioClipGainLine, AudioClipReadout } from "./AudioClipMarks";
import { AudioWaveBars } from "./AudioWaveBars";

interface Drag
{
  readonly mode: AudioClipDragMode;
  readonly x: number;
  readonly y: number;
  readonly left: number;
  readonly right: number;
  readonly fine: FineDrag;
}

const CURSORS = { move: "cursor-move", slip: "cursor-col-resize", fade: "cursor-crosshair", gain: "cursor-ns-resize", cut: "cursor-text" } as const;

export function AudioClipBlock({ piece, cellBars, tone, width, selected, onSelect }: {
  readonly piece: SongAudioPiece;
  readonly cellBars: number;
  readonly tone: SongRoleTone;
  readonly width: number;
  readonly selected: boolean;
  readonly onSelect: (cell: ClipSelection, column: SongBoardColumn) => void;
})
{
  const { t } = useTranslation("home");
  const takes = useTakeClips();
  const { tool, snap } = useAudioTool(piece.selection.track);
  const { locked } = useEditLock();
  const block = useRef<HTMLSpanElement>(null);
  const drag = useRef<Drag | null>(null);
  const [draft, setDraft] = useState<{ readonly mode: AudioClipDragMode; readonly value: number } | null>(null);
  const latest = useRef<{ readonly mode: AudioClipDragMode; readonly value: number } | null>(null);
  const [cutAt, setCutAt] = useState<number | null>(null);
  const moved = useRef(false);
  const { audio } = piece;
  const barPixels = width / Math.max(1, cellBars);
  const length = audio.offset === null ? audio.bars : (audio.songBars ?? piece.before + piece.bars);
  const { wave, loudest, prepared, takeBars, contour } = useAudioClipWave(piece);
  const barSeconds = AudioClipDrag.barSeconds(piece);
  const limits: AudioClipDragLimits = { audio, takeBars, barSeconds, length, snap };
  const own = !piece.continued;
  const last = !piece.continues;
  const editable = !locked;
  const trims = editable && (tool === "move" || tool === "slip");

  const valueAt = (current: Drag, event: ReactPointerEvent, fine: { readonly clientY: number }): number => {
    const msPerPixel = ((barSeconds ?? 0) * 1000) / barPixels;
    const bars = (event.clientX - current.x) / barPixels;

    switch (current.mode) {
      case "fadeIn":
        return (event.clientX - current.left) * msPerPixel;
      case "fadeOut":
        return (current.right - event.clientX) * msPerPixel;
      case "gain":
        return audio.gain - (fine.clientY - current.y) * AUDIO_CLIP_DRAG.gainDbPerPixel;
      case "move":
        return snap === "bar" ? Math.round(bars) * audio.beats : Math.round(bars * audio.beats);
      default:
        return Math.round(bars);
    }
  };

  const bodyMode = (event: ReactPointerEvent): AudioClipDragMode | null => {
    switch (tool) {
      case "move":
        return own ? "move" : null;
      case "slip":
        return "slip";
      case "gain":
        return "gain";
      case "cut":
        return null;

      case "fade": {
        const box = block.current?.getBoundingClientRect();
        const nearStart = box === undefined || event.clientX < box.left + box.width / 2;

        if (own && (nearStart || !last)) {
          return "fadeIn";
        }

        return last ? "fadeOut" : null;
      }
    }
  };

  const start = (mode: AudioClipDragMode | null) => (event: ReactPointerEvent<HTMLSpanElement>): void => {
    const box = block.current?.getBoundingClientRect();

    if (!editable || event.button !== 0 || mode === null || box === undefined) {
      return;
    }

    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    DragFocus.follow(event.currentTarget, event);
    drag.current = { mode, x: event.clientX, y: event.clientY, left: box.left, right: box.right, fine: new FineDrag(event) };
    moved.current = false;
    latest.current = null;
  };

  const move = (event: ReactPointerEvent<HTMLSpanElement>): void => {
    const current = drag.current;

    if (current === null) {
      if (tool === "cut" && editable) {
        const box = block.current?.getBoundingClientRect();

        setCutAt(box === undefined ? null : AudioClipCut.bar(piece, piece.start + (event.clientX - box.left + (own ? 2 : 0)) / barPixels));
      }

      return;
    }

    moved.current ||= Math.abs(event.clientX - current.x) > 2 || Math.abs(event.clientY - current.y) > 2;

    const fine = current.fine.move(event);

    if (moved.current) {
      latest.current = { mode: current.mode, value: AudioClipDrag.clamp(current.mode, valueAt(current, event, fine), limits) };
      setDraft(latest.current);
    }
  };

  const cancel = (): void => {
    drag.current = null;
    latest.current = null;
    setDraft(null);
  };

  const end = (event: ReactPointerEvent<HTMLSpanElement>): void => {
    const current = drag.current;
    const finished = latest.current;

    cancel();

    if (current === null || finished === null || !editable) {
      return;
    }

    event.stopPropagation();

    const patch = AudioClipDrag.params(finished.mode, finished.value, limits);

    if (patch !== null) {
      takes?.files.applyScoreTransaction([{ kind: "setClip", address: piece.selection, patch: { params: patch.params, removeParams: patch.remove } }], { source: "user" });
    }
  };

  const select = (event: ReactMouseEvent): void => {
    event.stopPropagation();

    if (moved.current) {
      return;
    }

    const files = takes?.files;
    const score = files === undefined ? null : SongScoreCache.parse(files.currentSong()?.score ?? "");
    const commands = tool !== "cut" || !editable || cutAt === null || score === null ? null : AudioClipCut.commands(score, piece, cutAt, AudioClipPlayedPitch.semitones(takes?.clips ?? null, audio));

    if (commands !== null) {
      files?.applyScoreTransaction(commands, { source: "user" });
    }

    if (commands === null || !selected) {
      onSelect(piece.selection, piece.column);
    }
  };

  const shift = (mode: AudioClipDragMode): number => (draft?.mode === mode ? draft.value : 0);
  const begin = piece.start + shift("move") / audio.beats + shift("trimStart");
  const room = cellBars - begin;
  const drawn = draft?.mode === "move" && own ? Math.min(audio.songBars ?? Infinity, room) : piece.bars - shift("trimStart") + shift("resize");
  const bars = Math.max(0, Math.min(drawn, room));
  const fadePixels = (ms: number): number => (barSeconds === null || barSeconds <= 0 ? 0 : Math.min(bars * barPixels, (ms / 1000 / barSeconds) * barPixels));
  const fadeIn = own ? fadePixels(draft?.mode === "fadeIn" ? draft.value : audio.fadeIn) : 0;
  const fadeOut = last ? fadePixels(draft?.mode === "fadeOut" ? draft.value : audio.fadeOut) : 0;
  const gain = draft?.mode === "gain" ? draft.value : audio.gain;
  const decibels = t("bootstrap.audioClip.decibels", { value: gain > 0 ? `+${gain}` : gain });
  const readout = draft === null ? null : AudioClipDragReadout.of(draft.mode, draft.value, limits);
  const inset = { left: own ? 2 : 0, right: last ? 2 : 0 };
  const label = audio.offset === null ? t("bootstrap.boardAudioClipBars", { from: audio.from, to: audio.from + audio.bars - 1 }) : t("bootstrap.boardAudioClipSeconds", { offset: audio.offset });
  const ariaLabel = audio.offset === null ? t("bootstrap.boardAudioClip", { from: audio.from, to: audio.from + audio.bars - 1 }) : t("bootstrap.boardAudioClipAsIs", { offset: audio.offset });
  const moveElsewhere = tool === "move" && !own;
  const hint = t(`bootstrap.audioTools.clipHints.${moveElsewhere ? "moveFromStart" : tool}`);
  const notes = [...(piece.refused ? [t("bootstrap.audioTools.refused")] : []), ...(piece.overhangs ? [t("bootstrap.audioTools.overhang")] : [])];
  const title = [editable ? hint : t("bootstrap.audioTools.clipHints.locked"), ...notes].join(" · ");

  const edge = (side: "start" | "end") => (
    <span
      aria-hidden="true"
      className={cn(
        "absolute inset-y-0 z-10 flex w-2 cursor-ew-resize items-center justify-center transition-colors hover:bg-foreground/15 data-drag-active:bg-primary/40",
        side === "start" ? "left-0" : "right-0",
      )}
      data-testid={side === "start" ? "song-audio-clip-start" : "song-audio-clip-edge"}
      onPointerCancel={cancel}
      onPointerDown={start(side === "start" ? "trimStart" : "resize")}
      onPointerMove={move}
      onPointerUp={end}
    >
      <span
        className={cn(
          "h-1/2 w-1 rounded-full bg-foreground/70 opacity-0 transition-opacity group-hover/clip:opacity-100",
          draft?.mode === (side === "start" ? "trimStart" : "resize") && "bg-primary opacity-100",
        )}
      />
    </span>
  );

  const layout = AudioClipPieceLayout.of({
    mode: draft?.mode ?? null,
    value: draft?.value ?? 0,
    start: piece.start,
    bars: piece.bars,
    begin,
    shown: bars,
    barPixels,
    inset,
    waveInset: { left: own ? 4 : 0, right: last ? 4 : 0 },
  });

  const { box, extension } = layout;

  return (
    <>
      {layout.ghost && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-1.5 rounded-md border border-dashed border-foreground/40"
          data-testid="song-audio-clip-ghost"
          style={layout.original}
        />
      )}
      <span
        ref={block}
        aria-hidden={piece.continued ? true : undefined}
        aria-label={piece.continued ? undefined : [ariaLabel, ...notes].join(" · ")}
        className={cn(
          "group/clip absolute inset-y-1.5 overflow-hidden rounded-md border transition-[filter,opacity] select-none hover:brightness-110",
          editable && !moveElsewhere && CURSORS[tool],
          !editable && "cursor-not-allowed",
          piece.continued && "rounded-l-none border-l-0",
          piece.continues && "rounded-r-none border-r-0",
          audio.muted && "opacity-45 saturate-50",
          piece.refused && "border-dashed border-destructive/70",
          tone.block,
          selected && "border-primary bg-primary/10",
          draft !== null && "brightness-110",
          "data-drag-active:border-primary",
        )}
        data-muted={audio.muted ? "true" : undefined}
        data-refused={piece.refused ? "true" : undefined}
        data-testid={piece.continued ? "song-audio-clip-piece" : "song-audio-clip"}
        data-tool={tool}
        style={box}
        title={title}
        onClick={select}
        onPointerCancel={cancel}
        onPointerDown={(event) => {
          moved.current = false;
          start(bodyMode(event))(event);
        }}
        onPointerLeave={() => setCutAt(null)}
        onPointerMove={move}
        onPointerUp={end}
      >
        {wave !== null && (
          <AudioWaveBars
            className={cn("inset-y-3.5 transition-opacity duration-300", own ? "left-1" : "left-0", last ? "right-1" : "right-0", prepared ? "opacity-80" : "opacity-55", tone.note)}
            loudest={loudest}
            style={layout.wave}
            wave={wave}
          />
        )}
        <VoiceContour className={cn("inset-y-3.5 text-foreground/55", own ? "left-1" : "left-0", last ? "right-1" : "right-0")} segments={contour} />
        {extension !== null && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 border-l border-dashed border-foreground/40 bg-foreground/5"
            data-testid="song-audio-clip-extension"
            style={extension}
          />
        )}
        {own && <AudioClipFade active={draft?.mode === "fadeIn"} handle={editable && tool === "fade"} side="in" width={fadeIn} />}
        {last && <AudioClipFade active={draft?.mode === "fadeOut"} handle={editable && tool === "fade"} side="out" width={fadeOut} />}
        {editable && tool === "gain" && <AudioClipGainLine active={draft?.mode === "gain"} gain={gain} label={own || draft?.mode === "gain" ? decibels : null} />}
        {own && (
          <span
            className={cn(
              "pointer-events-none absolute top-0.5 flex max-w-[calc(100%-0.5rem)] items-center gap-1 overflow-hidden text-[9px] font-medium whitespace-nowrap text-foreground/70",
              editable && tool === "fade" ? "left-4" : "left-1",
            )}
          >
            {label}
            {audio.muted && <span>{t("bootstrap.boardAudioMuted")}</span>}
          </span>
        )}
        {gain !== 0 && own && tool !== "gain" && (
          <span className="pointer-events-none absolute top-0.5 right-1.5 text-[9px] font-medium text-foreground/70 tabular-nums" data-testid="song-audio-clip-gain">
            {decibels}
          </span>
        )}
        {tool === "cut" && cutAt !== null && (
          <AudioClipCutLine
            label={t(piece.continued ? "bootstrap.audioTools.cutHere" : "bootstrap.audioTools.trimHere")}
            left={(piece.start + cutAt - piece.before - begin) * barPixels - inset.left}
            trims={!piece.continued}
          />
        )}
        {piece.overhangs && <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 right-0 w-1 bg-warning/80" data-testid="song-audio-clip-overhang" />}
        {trims && own && edge("start")}
        {trims && last && edge("end")}
      </span>
      {readout !== null && <AudioClipReadout left={layout.anchor} text={t(`bootstrap.audioTools.readout.${readout.key}`, readout.values)} />}
    </>
  );
}
