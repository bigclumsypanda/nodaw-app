import { Sparkles, X } from "lucide-react";
import { useTranslation } from "react-i18next";

import type { TakeAnalysisState } from "@/Application/Projects/Takes/Interfaces/TakeAnalysisState";
import { Button } from "@/Views/Components/Ui/button";
import { Progress } from "@/Views/Components/Ui/progress";
import { useModelObtainable } from "@/Views/Hooks/Content/useModelObtainable";

const SEPARATION_LABELS: Readonly<Record<string, string>> = { demucs: "fast", "partly-clean": "partly", clean: "clean" };

export function TakeCleanVocals({ separation, state, onPrepare, onCancel, onOpenContent }: {
  readonly separation: string;
  readonly state: TakeAnalysisState;
  readonly onPrepare: () => void;
  readonly onCancel: () => void;
  readonly onOpenContent: () => void;
})
{
  const { t } = useTranslation("home");
  const status = state.status;
  const running = status.state === "running" || status.state === "queued";
  const canGetPack = useModelObtainable("vocal-separation");

  return (
    <div className="flex items-center gap-2 text-xs" data-testid="take-clean-vocals">
      <span className="shrink-0 text-muted-foreground">{t(`files.take.vocals.${SEPARATION_LABELS[separation] ?? "fast"}`)}</span>
      {running && (
        <>
          <Progress className="h-1.5 flex-1" value={status.state === "running" ? status.fraction * 100 : 0} />
          <span className="shrink-0 tabular-nums">{status.state === "running" ? `${Math.round(status.fraction * 100)} %` : t("files.take.queued")}</span>
          <Button aria-label={t("files.take.cancel")} size="icon" variant="ghost" className="size-6" onClick={onCancel}>
            <X aria-hidden="true" />
          </Button>
        </>
      )}
      {!running && status.state === "unavailable" && canGetPack && (
        <Button className="h-6 px-2 text-xs" variant="link" onClick={onOpenContent}>
          {t("files.take.cleanPack")}
        </Button>
      )}
      {!running && status.state !== "unavailable" && separation !== "clean" && (
        <Button className="h-6 px-2 text-xs" data-testid="take-prepare-clean" size="sm" variant="outline" onClick={onPrepare}>
          <Sparkles aria-hidden="true" />
          {t("files.take.prepareClean")}
        </Button>
      )}
      {status.state === "failed" && <span className="text-warning">{status.message}</span>}
    </div>
  );
}
