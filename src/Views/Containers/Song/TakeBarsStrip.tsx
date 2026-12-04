import { type PointerEvent as ReactPointerEvent, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { useTakeStemWave } from "@/Views/Hooks/Song/useTakeStemWave";
import { cn } from "@/Views/Lib/Cn/cn";
import { DragFocus } from "@/Views/Lib/Drag/DragFocus";
import { AUDIO_CLIP_WAVE } from "@/Views/Models/Song/Config/AudioClipConfig";

import { AudioWaveBars } from "./AudioWaveBars";

type StripDrag = { readonly part: "range" | "start" | "end"; readonly x: number; readonly barPixels: number };

export function TakeBarsStrip({ file, stem, from, bars, takeBars, disabled = true, onChange }: {
  readonly file: string;
  readonly stem: string;
  readonly from: number;
  readonly bars: number;
  readonly takeBars: number;
  readonly disabled?: boolean;
  readonly onChange?: (from: number, bars: number) => void;
})
{
  const { t } = useTranslation("home");
  const wave = useTakeStemWave(file, stem, 1, takeBars, AUDIO_CLIP_WAVE.stripPoints);
  const strip = useRef<HTMLDivElement>(null);
  const drag = useRef<StripDrag | null>(null);
  const [draft, setDraft] = useState<{ readonly from: number; readonly bars: number } | null>(null);
  const latest = useRef<{ readonly from: number; readonly bars: number } | null>(null);
  const shown = draft ?? { from, bars };
  const left = ((shown.from - 1) / takeBars) * 100;
  const width = (Math.min(shown.bars, takeBars - shown.from + 1) / takeBars) * 100;
  const editable = !disabled && onChange !== undefined;

  const range = (current: StripDrag, event: ReactPointerEvent): { readonly from: number; readonly bars: number } => {
    const steps = Math.round((event.clientX - current.x) / current.barPixels);
    const end = from + bars - 1;

    switch (current.part) {
      case "range":
        return { from: Math.max(1, Math.min(from + steps, takeBars - bars + 1)), bars };

      case "start": {
        const start = Math.min(Math.max(1, from + steps), end);

        return { from: start, bars: end - start + 1 };
      }

      case "end":
        return { from, bars: Math.min(Math.max(1, bars + steps), takeBars - from + 1) };
    }
  };

  const start = (part: StripDrag["part"]) => (event: ReactPointerEvent<HTMLElement>): void => {
    const box = strip.current?.getBoundingClientRect();

    if (!editable || event.button !== 0 || box === undefined || box.width <= 0) {
      return;
    }

    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    DragFocus.follow(event.currentTarget, event);
    drag.current = { part, x: event.clientX, barPixels: box.width / takeBars };
    latest.current = null;
  };

  const move = (event: ReactPointerEvent): void => {
    if (drag.current !== null) {
      latest.current = range(drag.current, event);
      setDraft(latest.current);
    }
  };

  const cancel = (): void => {
    drag.current = null;
    latest.current = null;
    setDraft(null);
  };

  const end = (): void => {
    const finished = latest.current;

    cancel();

    if (finished !== null && (finished.from !== from || finished.bars !== bars)) {
      onChange?.(finished.from, finished.bars);
    }
  };

  const handle = (side: "start" | "end") => (
    <span
      aria-hidden="true"
      className={cn("group/edge absolute inset-y-0 w-2 cursor-ew-resize", side === "start" ? "-left-1" : "-right-1")}
      data-testid={`audio-clip-strip-${side}`}
      onPointerCancel={cancel}
      onPointerDown={start(side)}
      onPointerMove={move}
      onPointerUp={end}
    >
      <span className="absolute inset-y-1.5 left-1/2 w-0.5 -translate-x-1/2 rounded-full bg-primary transition-[width] group-hover/edge:w-1 group-data-drag-active/edge:w-1" />
    </span>
  );

  return (
    <div
      ref={strip}
      aria-label={t("bootstrap.audioClip.strip", { from: shown.from, to: shown.from + shown.bars - 1, bars: takeBars })}
      className="relative h-12 w-full shrink-0 overflow-hidden rounded-md border bg-muted/30"
      data-testid="audio-clip-strip"
      role="img"
    >
      {wave !== null && <AudioWaveBars className="inset-x-1 inset-y-1.5 text-muted-foreground/60" wave={wave} />}
      <span
        aria-hidden="true"
        className={cn(
          "absolute inset-y-0 rounded-sm border border-primary/70 bg-primary/15",
          draft === null && "transition-[left,width] duration-200 ease-out",
          editable && "cursor-grab transition-colors hover:bg-primary/25 active:cursor-grabbing",
        )}
        data-testid="audio-clip-strip-range"
        style={{ left: `${left}%`, width: `${width}%` }}
        onPointerCancel={cancel}
        onPointerDown={start("range")}
        onPointerMove={move}
        onPointerUp={end}
      >
        {editable && handle("start")}
        {editable && handle("end")}
      </span>
    </div>
  );
}
