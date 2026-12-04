import { useEffect, useRef, useState } from "react";

import type { SliderDraft } from "./Interfaces/SliderDraft";

export function useSliderDraft(committed: number, onCommit: (value: number) => void, onPreview?: (value: number | null) => void): SliderDraft
{
  const [dragged, setDragged] = useState<number | null>(null);
  // A keyboard step of a controlled Radix slider commits before it reports the change; that change is already written.
  const justCommitted = useRef<number | null>(null);
  const frame = useRef<number | null>(null);
  const pending = useRef<number | null>(null);
  const value = dragged ?? committed;

  useEffect(() => () => {
    if (frame.current !== null) {
      cancelAnimationFrame(frame.current);
    }
  }, []);

  const preview = (next: number): void => {
    if (onPreview === undefined) {
      return;
    }

    pending.current = next;

    if (frame.current !== null) {
      return;
    }

    frame.current = requestAnimationFrame(() => {
      frame.current = null;

      if (pending.current !== null) {
        onPreview(pending.current);
      }
    });
  };

  const endPreview = (next: number): void => {
    pending.current = null;

    if (next === committed) {
      onPreview?.(null);
    }
  };

  return {
    value,
    dragging: dragged !== null,
    sliderProps: {
      value: [value],
      onValueChange: (values) => {
        const next = values[0] ?? committed;

        if (next !== justCommitted.current) {
          setDragged(next);
          preview(next);
        }
      },
      onValueCommit: (values) => {
        const next = values[0] ?? committed;

        justCommitted.current = next;

        queueMicrotask(() => {
          justCommitted.current = null;
        });

        setDragged(null);
        endPreview(next);
        onCommit(next);
      },
    },
  };
}
