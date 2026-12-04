import { type KeyboardEvent, type PointerEvent, useRef, useState } from "react";

import { DragFocus } from "@/Views/Lib/Drag/DragFocus";
import { SONG_BOARD_TRACK_HEADER_WIDTH } from "@/Views/Models/Song/Config/SongBoardZoomConfig";
import { SONG_SCRUB_PAGE_FRAMES, SONG_SCRUB_STEP_FRAMES } from "@/Views/Models/Song/Config/SongScrubConfig";
import { SongPlayheadMath } from "@/Views/Models/Song/Models/SongPlayheadMath";

import type { SongScrub } from "./Interfaces/SongScrub";
import type { SongScrubInput } from "./Interfaces/SongScrubInput";

interface PendingSeek
{
  readonly frame: number;
  readonly from: number;
}

export function useSongScrub(input: SongScrubInput): SongScrub
{
  const [dragFrame, setDragFrame] = useState<number | null>(null);
  const dragging = useRef<number | null>(null);
  const [pending, setPending] = useState<PendingSeek | null>(null);
  const endFrame = input.parts[input.parts.length - 1]?.endFrame ?? 0;

  const frameAt = (clientX: number): number | null => {
    const content = input.contentRef.current;

    if (content === null) {
      return null;
    }

    const x = clientX - content.getBoundingClientRect().left - SONG_BOARD_TRACK_HEADER_WIDTH;

    return SongPlayheadMath.toFrame(x, input.parts, input.widths);
  };

  const seek = (frame: number): void => {
    const target = Math.min(Math.max(Math.round(frame), 0), endFrame);

    setPending({ frame: target, from: input.telemetry.position() });
    input.onSeek(target);
  };

  const onPointerDown = (event: PointerEvent<HTMLElement>): void => {
    const frame = event.button === 0 ? frameAt(event.clientX) : null;

    if (frame === null) {
      return;
    }

    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    DragFocus.follow(event.currentTarget, event);
    moveDrag(frame);
  };

  const onPointerMove = (event: PointerEvent<HTMLElement>): void => {
    const current = dragging.current;

    if (current === null) {
      return;
    }

    moveDrag(frameAt(event.clientX) ?? current);
  };

  const onPointerUp = (event: PointerEvent<HTMLElement>): void => {
    const current = dragging.current;

    if (current === null) {
      return;
    }

    const frame = frameAt(event.clientX) ?? current;

    moveDrag(null);
    seek(frame);
  };

  const moveDrag = (frame: number | null): void => {
    dragging.current = frame;
    setDragFrame(frame);
  };

  const keyboardTarget = (key: string): number | null => {
    const position = input.telemetry.position();

    switch (key) {
      case "ArrowLeft":
        return position - SONG_SCRUB_STEP_FRAMES;

      case "ArrowRight":
        return position + SONG_SCRUB_STEP_FRAMES;

      case "PageDown":
        return position - SONG_SCRUB_PAGE_FRAMES;

      case "PageUp":
        return position + SONG_SCRUB_PAGE_FRAMES;

      case "Home":
        return 0;

      case "End":
        return endFrame;

      default:
        return null;
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLElement>): void => {
    const target = keyboardTarget(event.key);

    if (target === null) {
      return;
    }

    event.preventDefault();
    seek(target);
  };

  const frameFor = (position: number): number => {
    if (dragFrame !== null) {
      return dragFrame;
    }

    const awaitingEngine = pending !== null && pending.from === position;

    return awaitingEngine ? pending.frame : position;
  };

  return {
    frameFor,
    scrubbing: dragFrame !== null,
    handlers: { onPointerDown, onPointerMove, onPointerUp, onPointerCancel: () => moveDrag(null), onKeyDown },
  };
}
