import { CircleAlert, CircleCheck, CircleDashed, CirclePause, LoaderCircle } from "lucide-react";
import { useTranslation } from "react-i18next";

import type { StudioSetupStatus } from "@/Application/Content/Interfaces/StudioSetupStatus";
import { Button } from "@/Views/Components/Ui/button";
import { Progress } from "@/Views/Components/Ui/progress";
import { ByteSizeLabel } from "@/Views/Lib/Format/ByteSizeLabel";
import type { StudioSetupRunListProps } from "@/Views/Models/Content/Interfaces/StudioSetupRunListProps";

const STATE_ICONS = {
  queued: CircleDashed,
  running: LoaderCircle,
  done: CircleCheck,
  failed: CircleAlert,
  stopped: CirclePause,
} satisfies Record<StudioSetupStatus["state"], unknown>;

const STATE_TONES = {
  queued: "text-muted-foreground",
  running: "animate-spin text-primary",
  done: "text-success",
  failed: "text-destructive",
  stopped: "text-muted-foreground",
} satisfies Record<StudioSetupStatus["state"], string>;

export function StudioSetupRunList({ names, run, onRetry }: StudioSetupRunListProps)
{
  const { t } = useTranslation("content");

  return (
    <ul className="flex flex-col divide-y rounded-lg border" data-testid="studio-setup-run">
      {[...run.items].map(([key, status]) => {
        const percent = status.total > 0 ? Math.round((status.done / status.total) * 100) : 0;
        const bytes = status.total > 0 ? `${ByteSizeLabel.format(status.done)} / ${ByteSizeLabel.format(status.total)}` : "";
        const Icon = STATE_ICONS[status.state];
        const testKey = key.replace(":", "-");

        return (
          <li key={key} className="flex flex-col gap-2 px-4 py-3" data-testid={`studio-setup-run-${testKey}`}>
            <div className="flex items-center gap-3">
              <Icon aria-hidden="true" className={`size-4 shrink-0 ${STATE_TONES[status.state]}`} />
              <span className="min-w-0 flex-1 truncate font-medium">{names.get(key) ?? key}</span>
              <span className="text-xs text-muted-foreground tabular-nums">{status.state === "running" && bytes !== "" ? bytes : t(`studioSetup.state.${status.state}`)}</span>
              {status.state === "failed" && <Button size="sm" variant="outline" onClick={() => onRetry(key)}>{t("studioSetup.retry")}</Button>}
              {status.state === "stopped" && !run.running && (
                <Button data-testid={`studio-setup-resume-${testKey}`} size="sm" variant="outline" onClick={() => onRetry(key)}>{t("studioSetup.resume")}</Button>
              )}
            </div>
            {status.state === "running" && <Progress aria-label={names.get(key) ?? key} className="ml-7 h-1.5 w-auto" value={percent} />}
            {status.state === "failed" && <p className="ml-7 text-xs text-destructive" role="alert">{status.error}</p>}
          </li>
        );
      })}
    </ul>
  );
}
