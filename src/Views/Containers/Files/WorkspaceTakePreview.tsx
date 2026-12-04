import { Music, Pause, Play, RotateCcw, TriangleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";

import type { WorkspaceFile } from "@/Domain/Project/Interfaces/WorkspaceFile";
import { WorkspaceFiles } from "@/Domain/Project/Models/WorkspaceFiles";
import { Badge } from "@/Views/Components/Ui/badge";
import { Button } from "@/Views/Components/Ui/button";
import { Progress } from "@/Views/Components/Ui/progress";
import { Slider } from "@/Views/Components/Ui/slider";
import { ToggleGroup, ToggleGroupItem } from "@/Views/Components/Ui/toggle-group";
import { useModelObtainable } from "@/Views/Hooks/Content/useModelObtainable";
import { type TakeSource, useTakePreview } from "@/Views/Hooks/Files/useTakePreview";
import { SliderTicks } from "@/Views/Models/App/Models/SliderTicks";
import type { WorkspaceTakeServices } from "@/Views/Models/Files/Interfaces/WorkspaceTakeServices";
import { TakeStatusLabels } from "@/Views/Models/Files/Models/TakeStatusLabels";

import { TakeCleanVocals } from "./TakeCleanVocals";
import { TakeSectionBar } from "./TakeSectionBar";
import { TakeUseInSong } from "./TakeUseInSong";
import { TakeVoiceStrip } from "./TakeVoiceStrip";

const SOURCES: readonly TakeSource[] = ["mix", "drums", "bass", "other", "vocals"];

function clock(seconds: number): string
{
  const whole = Math.max(0, Math.floor(seconds));

  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

export function WorkspaceTakePreview({ file, takes }: { readonly file: WorkspaceFile; readonly takes: WorkspaceTakeServices })
{
  const { t } = useTranslation("home");
  const preview = useTakePreview(file, takes);
  const { state, sketch, analysis } = preview;
  const label = TakeStatusLabels.of(state);
  const duration = analysis?.durationSeconds ?? 0;
  const analysable = useModelObtainable("music-analysis");

  if (state.status.state === "ready" && (sketch === null || analysis === null) && preview.failure === null) {
    return <p className="py-10 text-center text-sm text-muted-foreground">{t("files.previewLoading")}</p>;
  }

  if (state.status.state !== "ready" || sketch === null || analysis === null) {
    const status = state.status;
    const quiet = status.state === "unavailable" && !analysable;

    return (
      <div className="flex flex-col items-center gap-3 py-10 text-sm" data-testid="take-pending" role="status">
        {!quiet && (
          <span className={label.attention ? "flex items-center gap-2 text-warning" : "text-muted-foreground"}>
            {label.attention && <TriangleAlert aria-hidden="true" className="size-4" />}
            {t(label.key, label.values)}
            {status.state === "running" && state.etaSeconds !== null && ` · ${t("files.take.eta", { time: clock(state.etaSeconds) })}`}
          </span>
        )}
        {status.state === "running" && <Progress className="h-1.5 w-64" value={status.fraction * 100} />}
        {(status.state === "failed" || (status.state === "unavailable" && !quiet)) && <span className="max-w-md text-center text-xs text-muted-foreground">{status.message}</span>}
        {status.state === "failed" && (
          <Button size="sm" variant="outline" onClick={() => void takes.analyses.retry(file.sha256)}>
            <RotateCcw aria-hidden="true" />
            {t("files.take.retry")}
          </Button>
        )}
        {status.state === "unavailable" && !quiet && (
          <Button size="sm" variant="outline" onClick={takes.onOpenContent}>
            {t("files.take.openContent")}
          </Button>
        )}
        {preview.failure !== null && <span className="text-xs text-warning">{preview.failure}</span>}
        <TakeUseInSong file={file} sections={[]} takes={takes} />
      </div>
    );
  }

  const starts = sketch.sectionStarts;
  const sung = analysis.vocalActivity.length > 0;

  return (
    <div className="flex min-w-0 flex-col gap-4" data-testid="take-preview">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5" data-testid="take-facts">
          {sketch.labels.map((label) => <Badge key={label} className="tabular-nums" variant="secondary">{label}</Badge>)}
          {!sung && <Badge variant="outline">{t("files.take.instrumental")}</Badge>}
        </div>
        <Button data-testid="take-new-song" size="sm" variant="outline" onClick={() => takes.onNewSong(WorkspaceFiles.stem(file.name), sketch.score)}>
          <Music aria-hidden="true" />
          {t("files.take.newSong")}
        </Button>
        <TakeUseInSong file={file} sections={sketch.sections} takes={takes} />
      </div>
      <div className="flex flex-col gap-3 rounded-lg border bg-muted/20 p-3">
        <div className="flex items-center gap-3">
          <Button aria-label={t(preview.playing ? "files.take.pause" : "files.take.play")} data-testid="take-play" size="icon" variant="outline" onClick={preview.toggle}>
            {preview.playing ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />}
          </Button>
          <span className="w-24 shrink-0 text-xs text-muted-foreground tabular-nums">{`${clock(preview.position)} / ${clock(duration)}`}</span>
          <Slider
            aria-label={t("files.take.position")}
            className="flex-1"
            marks={SliderTicks.even(0, Math.max(1, duration))}
            max={Math.max(1, duration)}
            step={0.1}
            value={[preview.position]}
            onValueChange={(value) => preview.seek(value[0] ?? 0)}
          />
        </div>
        <TakeSectionBar position={preview.position} sections={sketch.sections} starts={starts} onPlay={preview.playFrom} />
        {sung && <TakeVoiceStrip analysis={analysis} position={preview.position} onPlay={preview.playFrom} />}
      </div>
      <ToggleGroup
        aria-label={t("files.take.solo")}
        className="flex-wrap"
        size="sm"
        spacing={2}
        type="single"
        value={preview.source}
        variant="outline"
        onValueChange={(value) => value !== "" && preview.solo(value as TakeSource)}
      >
        {SOURCES.map((source) => (
          <ToggleGroupItem
            key={source}
            className="px-3.5 data-[state=on]:border-primary/60 data-[state=on]:bg-primary/10 data-[state=on]:text-foreground"
            data-testid={`take-solo-${source}`}
            value={source}
          >
            {t(`files.take.sources.${source}`)}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      {sung && (
        <TakeCleanVocals
          separation={analysis.vocalSeparation}
          state={preview.clean}
          onCancel={() => void takes.analyses.cancel(file.sha256)}
          onOpenContent={takes.onOpenContent}
          onPrepare={() => void takes.analyses.requestCleanVocals(file.sha256)}
        />
      )}
      {preview.failure !== null && <p className="text-sm text-warning" role="alert">{preview.failure}</p>}
    </div>
  );
}
