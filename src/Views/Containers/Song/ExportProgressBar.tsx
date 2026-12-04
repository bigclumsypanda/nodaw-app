import { CircleAlert, CircleCheck, LoaderCircle, X } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Button } from "@/Views/Components/Ui/button";
import { useElapsedClock } from "@/Views/Hooks/Song/useElapsedClock";
import { cn } from "@/Views/Lib/Cn/cn";
import type { ExportProgressBarProps } from "@/Views/Models/Song/Interfaces/ExportProgressBarProps";
import { ExportStepLabel } from "@/Views/Models/Song/Models/ExportStepLabel";

export function ExportProgressBar({ activity, onDismiss }: ExportProgressBarProps)
{
  const { t } = useTranslation("home");
  const elapsed = useElapsedClock(activity.state === "running" ? activity.startedAt : null);
  const running = activity.state === "running";
  const percent = running && activity.fraction !== null ? Math.round(activity.fraction * 100) : null;

  return (
    <div
      aria-live="polite"
      className={cn(
        "flex shrink-0 animate-in items-center gap-3 border-b px-4 py-2 text-xs fade-in-0 duration-200",
        activity.state === "failed" ? "border-destructive/30 bg-destructive/5" : "bg-accent/40",
      )}
      data-state={activity.state}
      data-testid="export-progress"
      role="status"
    >
      {activity.state === "running" && <LoaderCircle aria-hidden="true" className="size-4 shrink-0 animate-spin text-primary" />}
      {activity.state === "done" && <CircleCheck aria-hidden="true" className="size-4 shrink-0 text-success" />}
      {activity.state === "failed" && <CircleAlert aria-hidden="true" className="size-4 shrink-0 text-destructive" />}
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <div className="flex min-w-0 items-baseline gap-2">
          <span className="shrink-0 font-medium text-foreground">{activity.title}</span>
          <span className="min-w-0 truncate text-muted-foreground" title={running ? undefined : activity.message}>
            {running ? ExportStepLabel.of(t, activity) : activity.message}
          </span>
          {running && <span className="ml-auto shrink-0 text-muted-foreground tabular-nums">{elapsed}</span>}
        </div>
        {running && (
          <div
            aria-label={t("bootstrap.exportProgress.label")}
            aria-valuemax={100}
            aria-valuemin={0}
            {...(percent === null ? {} : { "aria-valuenow": percent })}
            className="relative h-1.5 w-full overflow-hidden rounded-full bg-primary/15"
            role="progressbar"
          >
            {percent === null && <span className="nodaw-progress-sweep absolute inset-y-0 left-0 w-2/5 rounded-full bg-primary/60" />}
            {percent !== null && <span className="absolute inset-y-0 left-0 rounded-full bg-primary transition-[width] duration-150 ease-out" style={{ width: `${percent}%` }} />}
          </div>
        )}
      </div>
      {!running && (
        <Button aria-label={t("bootstrap.exportProgress.close")} className="size-6 shrink-0" size="icon" type="button" variant="ghost" onClick={onDismiss}>
          <X aria-hidden="true" className="size-3.5" />
        </Button>
      )}
    </div>
  );
}
