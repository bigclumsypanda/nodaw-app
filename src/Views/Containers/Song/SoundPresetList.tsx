import { useVirtualizer } from "@tanstack/react-virtual";
import { Check, Loader2, Play, Volume2 } from "lucide-react";
import { useRef } from "react";
import { useTranslation } from "react-i18next";

import { cn } from "@/Views/Lib/Cn/cn";
import { SOUND_PRESET_LIST_ROW } from "@/Views/Models/Song/Config/SoundDrawerConfig";
import { SOUND_SWAP_SOURCE_DOTS } from "@/Views/Models/Song/Config/SoundSwapSourceStyles";
import type { SoundPresetListProps } from "@/Views/Models/Song/Interfaces/SoundPresetListProps";
import type { SoundBrowserRow } from "@/Views/Models/Song/Types/SoundBrowserRow";
import { useEditLock } from "@/Views/Providers/EditLock/edit-lock-context";

import { SoundGlyphIcon } from "./SoundGlyphIcon";

export function SoundPresetList({ rows, current, trial, testIdOf, empty }: SoundPresetListProps)
{
  const { t } = useTranslation("home");
  const { locked } = useEditLock();
  const scroller = useRef<HTMLDivElement>(null);

  // eslint-disable-next-line react-hooks/incompatible-library
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scroller.current,
    estimateSize: () => SOUND_PRESET_LIST_ROW.estimate,
    overscan: SOUND_PRESET_LIST_ROW.overscan,
    getItemKey: (index) => rows[index]?.id ?? index,
  });

  const tryButton = (row: SoundBrowserRow) => {
    const state = trial.stateOf(row.id);

    return (
      <button
        aria-label={state === "idle" ? t("bootstrap.soundSwapTry", { name: row.name }) : t("bootstrap.soundSwapUntry")}
        className={cn(
          "grid size-8 shrink-0 place-items-center rounded-full border bg-card text-muted-foreground transition-colors hover:border-primary hover:text-primary",
          state === "loading" && "border-primary/60 text-primary",
          state === "playing" && "border-primary bg-primary text-primary-foreground ring-2 ring-primary/20 hover:text-primary-foreground",
        )}
        data-testid={`sound-try-${row.id}`}
        title={state === "idle" ? t("bootstrap.soundSwapTry", { name: row.name }) : t("bootstrap.soundSwapUntry")}
        type="button"
        onClick={() => trial.toggle(row.id)}
      >
        {state === "loading" && <Loader2 aria-hidden="true" className="size-3.5 animate-spin" />}
        {state === "playing" && <Volume2 aria-hidden="true" className="size-3.5" />}
        {state === "idle" && <Play aria-hidden="true" className="size-3 translate-x-px fill-current" />}
      </button>
    );
  };

  return (
    // Right padding keeps the play buttons clear of the overlay scrollbar WebKitGTK and WKWebView draw over content.
    <div ref={scroller} className="-ml-1 min-h-24 flex-1 overflow-y-auto pr-3.5 pl-1" data-testid="sound-drawer-presets">
      {rows.length === 0 && <p className="px-2 py-3 text-sm text-muted-foreground">{empty}</p>}
      <div className="relative w-full" style={{ height: virtualizer.getTotalSize() }}>
        {virtualizer.getVirtualItems().map((item) => {
          const row = rows[item.index];

          if (row === undefined) {
            return null;
          }

          const chosen = current === row.id;

          return (
            <div
              key={item.key}
              ref={virtualizer.measureElement}
              className="absolute top-0 left-0 flex w-full items-center gap-1.5 py-0.5"
              data-index={item.index}
              style={{ transform: `translateY(${item.start}px)` }}
            >
              <button
                aria-pressed={chosen}
                className={cn(
                  "flex min-w-0 flex-1 items-center gap-2.5 rounded-md border border-transparent px-2 py-1.5 text-left transition-[color,background-color,border-color,opacity] hover:bg-accent disabled:pointer-events-none disabled:opacity-60",
                  chosen && "border-primary/40 bg-primary/10",
                )}
                data-testid={testIdOf(row)}
                disabled={locked}
                title={row.about}
                type="button"
                onClick={() => trial.choose(row.id)}
              >
                <span aria-hidden="true" className={cn("grid size-8 shrink-0 place-items-center rounded-md bg-muted text-foreground/75", chosen && "bg-primary/15 text-primary")}>
                  <SoundGlyphIcon glyph={row.glyph} />
                </span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-sm font-medium">{row.name}</span>
                  <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
                    <span aria-hidden="true" className={cn("size-1.5 shrink-0 rounded-full", SOUND_SWAP_SOURCE_DOTS[row.source])} />
                    <span className="truncate">{row.origin}</span>
                  </span>
                </span>
                {chosen && <Check aria-label={t("bootstrap.soundBrowserChosen")} className="size-4 shrink-0 text-primary" />}
              </button>
              {trial.available && tryButton(row)}
            </div>
          );
        })}
      </div>
    </div>
  );
}
