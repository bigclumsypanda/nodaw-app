import { useLayoutEffect, useRef } from "react";

import { SONG_BOARD_TRACK_HEADER_WIDTH } from "@/Views/Models/Song/Config/SongBoardZoomConfig";
import type { SongPlayheadProps } from "@/Views/Models/Song/Interfaces/SongPlayheadProps";
import { SongPlayheadMath } from "@/Views/Models/Song/Models/SongPlayheadMath";

export function SongPlayhead({ telemetry, frameFor, scrubbing, handlers, parts, widths, scroller }: SongPlayheadProps)
{
  const lineRef = useRef<HTMLDivElement>(null);
  const initialX = SongPlayheadMath.toX(frameFor(telemetry.position()), parts, widths);

  useLayoutEffect(() => {
    const line = lineRef.current;
    const board = scroller.current;
    let animation: number | null = null;

    if (line === null) {
      return;
    }

    const draw = (): void => {
      const reported = telemetry.position();
      const held = frameFor(reported);
      const frame = held === reported ? telemetry.estimatedPosition(performance.now()) : held;
      const x = SongPlayheadMath.toX(frame, parts, widths);

      line.style.transform = `translateX(${x ?? 0}px)`;
      line.style.visibility = (x ?? 0) < (board?.scrollLeft ?? 0) ? "hidden" : "";
    };

    const tick = (): void => {
      draw();
      animation = requestAnimationFrame(tick);
    };

    const follow = (): void => {
      const animate = telemetry.playing() && !scrubbing;

      if (animate && animation === null) {
        tick();
      } else if (!animate) {
        stop();
        draw();
      }
    };

    const stop = (): void => {
      if (animation !== null) {
        cancelAnimationFrame(animation);
        animation = null;
      }
    };

    follow();

    const unsubscribe = telemetry.subscribe(follow);

    board?.addEventListener("scroll", draw, { passive: true });

    return () => {
      unsubscribe();
      stop();
      board?.removeEventListener("scroll", draw);
    };
  }, [frameFor, parts, scroller, scrubbing, telemetry, widths]);

  if (initialX === null) {
    return null;
  }

  return (
    <div
      ref={lineRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-y-0 z-[25] w-0.5 bg-primary shadow-[0_0_0_1px_var(--lane)] will-change-transform"
      data-testid="song-playhead"
      style={{ left: `${SONG_BOARD_TRACK_HEADER_WIDTH - 1}px`, transform: `translateX(${initialX}px)` }}
    >
      <span className="absolute top-0 -left-[5px] size-0 border-x-[6px] border-t-[8px] border-x-transparent border-t-primary" />
      <span
        className="pointer-events-auto absolute inset-y-0 -left-[3px] w-2 cursor-ew-resize touch-none transition-colors hover:bg-primary/25 data-drag-active:bg-primary/40"
        data-testid="song-playhead-handle"
        onPointerCancel={handlers.onPointerCancel}
        onPointerDown={handlers.onPointerDown}
        onPointerMove={handlers.onPointerMove}
        onPointerUp={handlers.onPointerUp}
      />
    </div>
  );
}
