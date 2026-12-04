import { type KeyboardEvent, type PointerEvent, useEffect, useRef, useState, type WheelEvent } from "react";
import { useTranslation } from "react-i18next";

import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/Views/Components/Ui/tooltip";
import { cn } from "@/Views/Lib/Cn/cn";
import { DragFocus } from "@/Views/Lib/Drag/DragFocus";
import { FineDrag } from "@/Views/Lib/Drag/FineDrag";
import { TRANSPORT_TEMPO_DRAG_PX, TRANSPORT_TEMPO_DRAG_THRESHOLD, TRANSPORT_TEMPO_RANGE, TRANSPORT_TEMPO_WHEEL_COMMIT_MS } from "@/Views/Models/Song/Config/TransportHeaderConfig";
import { useEditLock } from "@/Views/Providers/EditLock/edit-lock-context";

export interface TransportTempoControlProps
{
  readonly tempo: number;
  readonly onChange: (tempo: number) => void;
}

interface TempoDrag
{
  readonly y: number;
  readonly start: number;
  readonly fine: FineDrag;
  moved: boolean;
}

function clampTempo(value: number): number
{
  return Math.min(TRANSPORT_TEMPO_RANGE.max, Math.max(TRANSPORT_TEMPO_RANGE.min, Math.round(value * 10) / 10));
}

export function TransportTempoControl({ tempo, onChange }: TransportTempoControlProps)
{
  const { t } = useTranslation("home");
  const { locked } = useEditLock();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState("");
  const [scrub, setScrub] = useState<number | null>(null);
  const drag = useRef<TempoDrag | null>(null);
  const wheelTimer = useRef<number | null>(null);
  const shown = scrub ?? tempo;

  useEffect(() => () => {
    if (wheelTimer.current !== null) {
      window.clearTimeout(wheelTimer.current);
    }
  }, []);

  const commit = (value: number): void => {
    const next = clampTempo(value);

    setScrub(null);

    if (Number.isFinite(next) && next !== tempo) {
      onChange(next);
    }
  };

  const startEditing = (): void => {
    setText(String(tempo));
    setEditing(true);
  };

  const onPointerDown = (event: PointerEvent<HTMLButtonElement>): void => {
    if (event.button !== 0 || locked) {
      return;
    }

    event.currentTarget.setPointerCapture(event.pointerId);
    DragFocus.follow(event.currentTarget, event);
    drag.current = { y: event.clientY, start: tempo, fine: new FineDrag(event), moved: false };
  };

  const onPointerMove = (event: PointerEvent<HTMLButtonElement>): void => {
    const current = drag.current;

    if (current === null) {
      return;
    }

    const travel = current.y - current.fine.move(event).clientY;

    if (!current.moved && Math.abs(travel) < TRANSPORT_TEMPO_DRAG_THRESHOLD) {
      return;
    }

    current.moved = true;
    setScrub(clampTempo(Math.round(current.start + travel / TRANSPORT_TEMPO_DRAG_PX)));
  };

  const onPointerUp = (event: PointerEvent<HTMLButtonElement>): void => {
    const current = drag.current;

    drag.current = null;

    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }

    if (current === null) {
      return;
    }

    if (current.moved) {
      commit(scrub ?? tempo);

      return;
    }

    startEditing();
  };

  const onWheel = (event: WheelEvent<HTMLButtonElement>): void => {
    if (locked) {
      return;
    }

    const next = clampTempo(shown + (event.deltaY < 0 ? 1 : -1));

    setScrub(next);

    if (wheelTimer.current !== null) {
      window.clearTimeout(wheelTimer.current);
    }

    wheelTimer.current = window.setTimeout(() => {
      wheelTimer.current = null;
      commit(next);
    }, TRANSPORT_TEMPO_WHEEL_COMMIT_MS);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>): void => {
    const step = event.shiftKey ? 10 : 1;

    if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      event.preventDefault();
      commit(tempo + (event.key === "ArrowUp" ? step : -step));
    }
  };

  const onInputKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === "Enter") {
      event.currentTarget.blur();

      return;
    }

    if (event.key === "Escape") {
      setText(String(tempo));
      setEditing(false);

      return;
    }

    if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      event.preventDefault();

      const step = event.shiftKey ? 10 : 1;
      const current = Number.parseFloat(text);
      const base = Number.isFinite(current) ? current : tempo;

      setText(String(clampTempo(base + (event.key === "ArrowUp" ? step : -step))));
    }
  };

  if (editing) {
    return (
      <label className="flex h-7 items-center gap-1 rounded-md border border-primary bg-background px-2 ring-2 ring-ring/30" data-testid="transport-tempo">
        <input
          aria-label={t("bootstrap.transportTempoLabel")}
          autoFocus
          className="w-10 bg-transparent text-right text-xs font-medium tabular-nums outline-none"
          data-testid="transport-tempo-input"
          inputMode="decimal"
          value={text}
          onBlur={() => {
            const typed = Number.parseFloat(text.replace(",", "."));

            setEditing(false);

            if (Number.isFinite(typed)) {
              commit(typed);
            }
          }}
          onChange={(event) => setText(event.target.value)}
          onFocus={(event) => event.currentTarget.select()}
          onKeyDown={onInputKeyDown}
        />
        <span className="text-xs text-muted-foreground">{t("bootstrap.transportTempoUnit")}</span>
      </label>
    );
  }

  return (
    <TooltipProvider delayDuration={600}>
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            aria-label={t("bootstrap.transportTempoLabel")}
            className={cn(
              "flex h-7 cursor-ns-resize touch-none items-center rounded-md border px-2 text-xs font-medium tabular-nums transition-[color,background-color,opacity] outline-none select-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50",
              scrub !== null && "border-primary bg-primary/10 text-primary",
            )}
            data-testid="transport-tempo"
            disabled={locked}
            type="button"
            onClick={(event) => event.detail === 0 && startEditing()}
            onKeyDown={onKeyDown}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onWheel={onWheel}
          >
            {t("bootstrap.transportTempo", { bpm: shown })}
          </button>
        </TooltipTrigger>
        <TooltipContent side="bottom">{t("bootstrap.transportTempoHint")}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
