import { Volume2 } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import { Switch } from "@/Views/Components/Ui/switch";
import { ToggleGroup, ToggleGroupItem } from "@/Views/Components/Ui/toggle-group";
import { cn } from "@/Views/Lib/Cn/cn";
import { CLIP_DRUM_ACCENT_VELOCITY, CLIP_DRUM_PREVIEW_VELOCITY } from "@/Views/Models/Song/Config/ClipDrawerConfig";
import { CLIP_DRUM_CORE_LANES, CLIP_DRUM_LANE_LABELS } from "@/Views/Models/Song/Config/ClipDrumLaneLabels";
import { ClipDrumGridModel } from "@/Views/Models/Song/Models/ClipDrumGridModel";
import type { ClipDrumGrid as ClipDrumGridData } from "@/Views/Models/Song/Types/ClipDrumGrid";
import { useEditLock } from "@/Views/Providers/EditLock/edit-lock-context";

export interface ClipDrumGridProps
{
  readonly grid: ClipDrumGridData;
  readonly onPattern: (pattern: string) => void;
  readonly onPreviewHit?: (lane: string, velocity: number) => void;
}

export function ClipDrumGrid({ grid, onPattern, onPreviewHit }: ClipDrumGridProps)
{
  const { t } = useTranslation("home");
  const { locked } = useEditLock();
  const [barIndex, setBarIndex] = useState(0);
  const [allLanes, setAllLanes] = useState(false);

  useEffect(() => {
    if (barIndex >= grid.bars.length) {
      setBarIndex(0);
    }
  }, [barIndex, grid.bars.length]);

  if (grid.error !== null) {
    return <p className="text-xs text-muted-foreground" data-testid="clip-drum-error">{grid.error}</p>;
  }

  if (!grid.supported) {
    return <p className="text-xs text-muted-foreground" data-testid="clip-drum-unsupported">{t("bootstrap.clipDrawerNoDrums")}</p>;
  }

  const index = Math.min(barIndex, Math.max(0, grid.bars.length - 1));
  const bar = grid.bars[index];
  const used = new Set(grid.lanes.filter((lane) => grid.bars.some((candidate) => [...candidate.cells.keys()].some((key) => key.startsWith(`${lane}:`)))));
  const shown = allLanes ? grid.lanes : grid.lanes.filter((lane) => used.has(lane) || CLIP_DRUM_CORE_LANES.includes(lane));
  const hidden = shown.length < grid.lanes.length;
  const beat = Math.max(1, Math.round(grid.stepsPerBar / 4));
  const columns = { gridTemplateColumns: `repeat(${grid.stepsPerBar}, minmax(0, 1fr))` };

  const pickBar = (value: string): void => {
    if (value !== "") {
      setBarIndex(Number(value));
    }
  };

  const laneLabel = (lane: string): string => (CLIP_DRUM_LANE_LABELS[lane] === undefined ? lane : t(CLIP_DRUM_LANE_LABELS[lane]));

  const toggle = (lane: string, step: number): void => {
    const cell = bar?.cells.get(ClipDrumGridModel.cellKey(lane, step));

    if (cell === undefined || !cell.accent) {
      onPreviewHit?.(lane, cell === undefined ? CLIP_DRUM_PREVIEW_VELOCITY : CLIP_DRUM_ACCENT_VELOCITY);
    }

    onPattern(ClipDrumGridModel.toggle({ pattern: grid.pattern ?? "", barIndex: index, lane, step, stepsPerBar: grid.stepsPerBar, lanes: grid.lanes }));
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2" data-testid="clip-drum-grid">
      <div className="flex flex-wrap items-center gap-2">
        {grid.bars.length > 1 && (
          <ToggleGroup size="sm" type="single" value={String(index)} variant="outline" onValueChange={pickBar}>
            {grid.bars.map((candidate) => (
              <ToggleGroupItem key={candidate.index} className="px-2.5 text-xs" data-testid={`clip-drum-bar-${candidate.index}`} value={String(candidate.index)}>
                {t("bootstrap.clipDrawerBar", { bar: candidate.index + 1 })}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        )}
        <span className="text-xs text-muted-foreground">{t("bootstrap.clipDrawerGridHint")}</span>
        {(hidden || allLanes) && (
          <label className="ml-auto flex items-center gap-2 text-xs text-muted-foreground">
            <Switch checked={allLanes} data-testid="clip-drum-all-lanes" size="sm" onCheckedChange={setAllLanes} />
            {t("bootstrap.clipDrawerAllLanes")}
          </label>
        )}
      </div>
      <div className="flex min-h-0 flex-1 flex-col overflow-auto rounded-lg border bg-card">
        <div className="sticky top-0 z-10 flex h-6 shrink-0 border-b bg-card">
          <span className="sticky left-0 w-36 shrink-0 border-r bg-card" />
          <div className="grid min-w-[32rem] flex-1 gap-1 px-2" style={columns}>
            {Array.from({ length: grid.stepsPerBar }, (_, step) => (
              <span
                key={step}
                className={cn("flex items-center text-[10px] tabular-nums", step % beat === 0 ? "font-medium text-foreground" : "text-muted-foreground/60", step > 0 && step % beat === 0 && "ml-1")}
              >
                {step % beat === 0 ? step / beat + 1 : "·"}
              </span>
            ))}
          </div>
        </div>
        {shown.map((lane) => (
          <div key={lane} className="flex max-h-12 min-h-8 flex-1 border-b last:border-b-0">
            <button
              aria-label={t("bootstrap.clipDrawerHearLane", { lane: laneLabel(lane) })}
              className={cn(
                "group sticky left-0 z-[1] flex w-36 shrink-0 items-center gap-2 border-r bg-card px-2.5 text-left text-xs transition-colors hover:bg-accent",
                used.has(lane) ? "font-medium text-foreground" : "text-muted-foreground",
              )}
              data-testid={`clip-drum-lane-${lane}`}
              title={lane}
              type="button"
              onClick={() => onPreviewHit?.(lane, CLIP_DRUM_PREVIEW_VELOCITY)}
            >
              <span className={cn("size-1.5 shrink-0 rounded-full", used.has(lane) ? "bg-primary" : "bg-muted-foreground/30")} />
              <span className="min-w-0 flex-1 truncate">{laneLabel(lane)}</span>
              <Volume2 aria-hidden="true" className="size-3.5 shrink-0 opacity-0 transition-opacity group-hover:opacity-70" />
            </button>
            <div className="grid min-w-[32rem] flex-1 items-stretch gap-1 px-2 py-1" style={columns}>
              {Array.from({ length: grid.stepsPerBar }, (_, step) => {
                const cell = bar?.cells.get(ClipDrumGridModel.cellKey(lane, step));
                const offBeat = Math.floor(step / beat) % 2 === 1;

                return (
                  <button
                    key={step}
                    aria-label={t("bootstrap.clipDrawerStep", { lane: laneLabel(lane), step: step + 1 })}
                    aria-pressed={cell !== undefined}
                    className={cn(
                      "flex items-end justify-center rounded-md border border-transparent p-0.5 transition-colors disabled:pointer-events-none",
                      cell === undefined && (offBeat ? "bg-muted/50 hover:border-primary/40 hover:bg-accent" : "bg-muted hover:border-primary/40 hover:bg-accent"),
                      cell !== undefined && "bg-primary/15 hover:bg-primary/25",
                      step > 0 && step % beat === 0 && "ml-1",
                    )}
                    data-accent={cell?.accent === true ? "true" : "false"}
                    data-testid={`clip-drum-cell-${lane}-${step}`}
                    disabled={locked}
                    type="button"
                    onClick={() => toggle(lane, step)}
                  >
                    {cell !== undefined && <span className={cn("block w-full rounded-sm", cell.accent ? "h-full bg-primary" : "h-2/3 bg-primary/70")} />}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
