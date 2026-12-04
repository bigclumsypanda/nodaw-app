import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import { DragFocus } from "@/Views/Lib/Drag/DragFocus";
import { SONG_BOARD_DEFAULT_PIXELS_PER_BAR, SONG_BOARD_TRACK_HEADER_WIDTH, SONG_BOARD_ZOOM_FACTOR } from "@/Views/Models/Song/Config/SongBoardZoomConfig";
import { SongBoardZoom } from "@/Views/Models/Song/Models/SongBoardZoom";

import type { SongBoardZoomInput } from "./Interfaces/SongBoardZoomInput";
import type { SongBoardZoomState } from "./Interfaces/SongBoardZoomState";

const ZOOMING_MS = 250;

interface Anchor
{
  readonly column: number;
  readonly share: number;
  readonly viewport: number;
}

export function useSongBoardZoom({ scroller, bars, songKey }: SongBoardZoomInput): SongBoardZoomState
{
  const [pixelsPerBar, setPixelsPerBar] = useState(SONG_BOARD_DEFAULT_PIXELS_PER_BAR);
  const [fitMode, setFitMode] = useState(true);
  const widths = useMemo(() => bars.map((count) => SongBoardZoom.columnWidth(count, pixelsPerBar)), [bars, pixelsPerBar]);
  const anchor = useRef<Anchor | null>(null);
  const settle = useRef<number | undefined>(undefined);
  const latest = useRef({ pixelsPerBar, widths });

  latest.current = { pixelsPerBar, widths };

  useEffect(() => {
    setFitMode(true);
  }, [songKey]);

  useEffect(() => {
    if (!fitMode || scroller === null || bars.length === 0) {
      return;
    }

    const fit = (): void => {
      if (scroller.clientWidth > 0) {
        setPixelsPerBar(SongBoardZoom.fitPixelsPerBar(scroller.clientWidth, bars));
      }
    };

    fit();

    if (typeof ResizeObserver === "undefined") {
      return;
    }

    const observer = new ResizeObserver(fit);

    observer.observe(scroller);

    return () => observer.disconnect();
  }, [bars, fitMode, scroller]);

  useEffect(() => () => window.clearTimeout(settle.current), []);

  const zoom = (factor: number, viewport?: number): void => {
    setFitMode(false);

    const current = latest.current.pixelsPerBar;
    const next = SongBoardZoom.scale(current, factor);

    if (scroller === null || next === current) {
      return;
    }

    const at = Math.max(SONG_BOARD_TRACK_HEADER_WIDTH, viewport ?? (SONG_BOARD_TRACK_HEADER_WIDTH + scroller.clientWidth) / 2);

    anchor.current = { ...SongBoardZoom.locate(scroller.scrollLeft + at - SONG_BOARD_TRACK_HEADER_WIDTH, latest.current.widths), viewport: at };
    scroller.setAttribute("data-zooming", "");
    window.clearTimeout(settle.current);
    settle.current = window.setTimeout(() => scroller.removeAttribute("data-zooming"), ZOOMING_MS);
    setPixelsPerBar(next);
  };

  useLayoutEffect(() => {
    const held = anchor.current;

    anchor.current = null;

    if (held !== null && scroller !== null) {
      scroller.scrollLeft = SONG_BOARD_TRACK_HEADER_WIDTH + SongBoardZoom.position(held, widths) - held.viewport;
    }
  }, [scroller, widths]);

  useEffect(() => {
    if (scroller === null) {
      return;
    }

    const onWheel = (event: WheelEvent): void => {
      if (event.ctrlKey) {
        event.preventDefault();

        if (event.deltaY !== 0) {
          zoom(event.deltaY < 0 ? SONG_BOARD_ZOOM_FACTOR : 1 / SONG_BOARD_ZOOM_FACTOR, event.clientX - scroller.getBoundingClientRect().left);
        }

        return;
      }

      if (event.shiftKey && event.deltaX === 0) {
        event.preventDefault();
        scroller.scrollLeft += event.deltaY;
      }
    };

    const onPointerDown = (event: PointerEvent): void => {
      if (event.button !== 1) {
        return;
      }

      event.preventDefault();
      DragFocus.follow(scroller, event, 1);

      const start = { x: event.clientX, y: event.clientY, left: scroller.scrollLeft, top: scroller.scrollTop };

      const onMove = (move: PointerEvent): void => {
        scroller.scrollLeft = start.left - (move.clientX - start.x);
        scroller.scrollTop = start.top - (move.clientY - start.y);
      };

      const onUp = (): void => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
      };

      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
    };

    scroller.addEventListener("wheel", onWheel, { passive: false });
    scroller.addEventListener("pointerdown", onPointerDown);

    return () => {
      scroller.removeEventListener("wheel", onWheel);
      scroller.removeEventListener("pointerdown", onPointerDown);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scroller]);

  return {
    pixelsPerBar,
    widths,
    fitMode,
    zoom: (factor) => zoom(factor),
    fit: () => setFitMode(true),
  };
}
