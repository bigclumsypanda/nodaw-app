import { LoaderCircle } from "lucide-react";
import { useTranslation } from "react-i18next";

import type { RenderAheadOpeningReport } from "@/Application/Audio/Interfaces/RenderAheadOpeningReport";
import { Button } from "@/Views/Components/Ui/button";
import { Card } from "@/Views/Components/Ui/card";
import { Progress } from "@/Views/Components/Ui/progress";
import { cn } from "@/Views/Lib/Cn/cn";
import type { OpeningProgress } from "@/Views/Models/App/Interfaces/OpeningProgress";

export function ProjectOpeningOverlay({ name, phase, progress, tracks, onSkip }: {
  readonly name: string;
  readonly phase: "file" | "song" | "switch";
  readonly progress?: OpeningProgress;
  readonly tracks?: RenderAheadOpeningReport | null;
  readonly onSkip?: () => void;
})
{
  const { t } = useTranslation("home");
  const plugins = phase !== "file" && progress !== undefined && progress.total > 0 ? progress : null;
  const preparing = phase !== "file" && tracks !== undefined && tracks !== null && tracks.total > 0 ? tracks : null;
  const starting = plugins !== null && plugins.ready < plugins.total;
  const done = (plugins?.ready ?? 0) + (preparing?.done ?? 0);
  const total = (plugins?.total ?? 0) + (preparing?.total ?? 0);
  let stage = t("opening.starting");
  let step: string | null = null;

  if (phase === "file") {
    stage = t("opening.file");
  } else if (starting) {
    step = t("opening.plugins", { ready: plugins.ready, total: plugins.total });
  } else if (preparing !== null) {
    stage = t("opening.preparing");
    step = t("opening.tracks", { done: preparing.done, total: preparing.total });
  }

  return (
    <div
      aria-live="polite"
      className={cn(
        "flex animate-in items-center justify-center fade-in-0 duration-200",
        phase === "switch" ? "absolute inset-0 z-40 bg-background/85 in-[.windowed]:rounded-br-[12px]" : "fixed inset-0 z-50 bg-background in-[.windowed]:rounded-[12px]",
      )}
      data-testid="project-opening"
      role="status"
    >
      <Card className="w-80 max-w-[calc(100%-2rem)] gap-4 px-5 py-5">
        <div className="flex items-center gap-3">
          <LoaderCircle aria-hidden="true" className="size-5 shrink-0 animate-spin text-muted-foreground" />
          <div className="flex min-w-0 flex-col gap-0.5">
            <p className="truncate text-sm font-medium">{t("opening.title", { name })}</p>
            <p className="text-xs text-muted-foreground">{stage}</p>
          </div>
        </div>
        {total > 0 && (
          <div className="flex flex-col gap-1.5" data-testid="project-opening-progress">
            <Progress aria-label={step ?? stage} value={(done / total) * 100} />
            {step !== null && (
              <p className="flex justify-between gap-2 text-xs text-muted-foreground tabular-nums">
                <span className="truncate">{step}</span>
                {starting && <span className="shrink-0">{t("opening.seconds", { count: plugins.seconds })}</span>}
              </p>
            )}
          </div>
        )}
        {preparing !== null && onSkip !== undefined && (
          <Button className="w-full" size="sm" type="button" variant="secondary" onClick={onSkip}>
            {t("opening.skip")}
          </Button>
        )}
      </Card>
    </div>
  );
}
