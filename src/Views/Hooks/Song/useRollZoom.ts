import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { DragFocus } from "@/Views/Lib/Drag/DragFocus";
import { CLIP_DRAWER_ROW_HEIGHT } from "@/Views/Models/Song/Config/ClipDrawerConfig";
import { CLIP_ROLL_ZOOM } from "@/Views/Models/Song/Config/ClipRollZoomConfig";

import type { RollZoom } from "./Interfaces/RollZoom";
import type { RollZoomInput } from "./Interfaces/RollZoomInput";

interface Anchor
{
  readonly axis: "x" | "y";
  readonly viewport: number;
  readonly share: number;
}

const clamp = (value: number, low: number, high: number): number => Math.min(high, Math.max(low, value));

export function useRollZoom({ scroller, bars }: RollZoomInput): RollZoom
{
  const [pixelsPerBar, setPixelsPerBar] = useState<number | null>(null);
  const [rowHeight, setRowHeight] = useState(CLIP_DRAWER_ROW_HEIGHT);
  const anchor = useRef<Anchor | null>(null);
  const latest = useRef({ pixelsPerBar, bars });

  latest.current = { pixelsPerBar, bars };

  const gridElement = (): HTMLElement | null => scroller.current?.querySelector<HTMLElement>("[data-roll-grid]") ?? null;

  const extent = (axis: "x" | "y"): { readonly start: number; readonly size: number } | null => {
    const view = scroller.current;
    const target = gridElement();

    if (view === null || target === null) {
      return null;
    }

    const box = view.getBoundingClientRect();
    const rect = target.getBoundingClientRect();

    if (axis === "x") {
      return { start: rect.left - box.left + view.scrollLeft, size: rect.width };
    }

    return { start: rect.top - box.top + view.scrollTop, size: rect.height };
  };

  const hold = (axis: "x" | "y", viewport?: number): void => {
    const view = scroller.current;
    const range = extent(axis);

    if (view === null || range === null || range.size <= 0) {
      return;
    }

    const at = viewport ?? (axis === "x" ? view.clientWidth : view.clientHeight) / 2;
    const scrolled = axis === "x" ? view.scrollLeft : view.scrollTop;

    anchor.current = { axis, viewport: at, share: (scrolled + at - range.start) / range.size };
  };

  const zoomWidth = (factor: number, viewport?: number): void => {
    const range = extent("x");
    const current = latest.current.pixelsPerBar ?? (range === null ? 0 : range.size / Math.max(1, latest.current.bars));

    if (current <= 0) {
      return;
    }

    hold("x", viewport);
    setPixelsPerBar(clamp(current * factor, CLIP_ROLL_ZOOM.minPixelsPerBar, CLIP_ROLL_ZOOM.maxPixelsPerBar));
  };

  const zoomHeight = (factor: number, viewport?: number): void => {
    hold("y", viewport);
    setRowHeight((height) => Math.round(clamp(height * factor, CLIP_ROLL_ZOOM.minRowHeight, CLIP_ROLL_ZOOM.maxRowHeight)));
  };

  useLayoutEffect(() => {
    const held = anchor.current;
    const view = scroller.current;

    anchor.current = null;

    if (held === null || view === null) {
      return;
    }

    const range = extent(held.axis);

    if (range === null) {
      return;
    }

    const position = range.start + held.share * range.size - held.viewport;

    if (held.axis === "x") {
      view.scrollLeft = position;

      return;
    }

    view.scrollTop = position;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pixelsPerBar, rowHeight]);

  useEffect(() => {
    const view = scroller.current;

    if (view === null) {
      return;
    }

    const onWheel = (event: WheelEvent): void => {
      const box = view.getBoundingClientRect();
      const step = event.deltaY < 0 ? CLIP_ROLL_ZOOM.step : 1 / CLIP_ROLL_ZOOM.step;

      if (event.ctrlKey && event.shiftKey) {
        event.preventDefault();
        zoomHeight(step, event.clientY - box.top);

        return;
      }

      if (event.ctrlKey) {
        event.preventDefault();
        zoomWidth(step, event.clientX - box.left);

        return;
      }

      if (event.shiftKey && event.deltaX === 0) {
        event.preventDefault();
        view.scrollLeft += event.deltaY;
      }
    };

    const onPointerDown = (event: PointerEvent): void => {
      if (event.button !== 1) {
        return;
      }

      event.preventDefault();
      DragFocus.follow(view, event, 1);

      const start = { x: event.clientX, y: event.clientY, left: view.scrollLeft, top: view.scrollTop };

      const onMove = (move: PointerEvent): void => {
        view.scrollLeft = start.left - (move.clientX - start.x);
        view.scrollTop = start.top - (move.clientY - start.y);
      };

      const onUp = (): void => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
      };

      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
    };

    view.addEventListener("wheel", onWheel, { passive: false });
    view.addEventListener("pointerdown", onPointerDown);

    return () => {
      view.removeEventListener("wheel", onWheel);
      view.removeEventListener("pointerdown", onPointerDown);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scroller]);

  return {
    pixelsPerBar,
    rowHeight,
    zoomWidth: (factor) => zoomWidth(factor),
    zoomHeight: (factor) => zoomHeight(factor),
    fit: () => setPixelsPerBar(null),
  };
}
