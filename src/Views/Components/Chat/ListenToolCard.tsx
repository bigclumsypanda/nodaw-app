import { Check, Eye, Loader2, Repeat, TriangleAlert } from "lucide-react";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";

import { ListenEventWindowReport } from "@/Application/Agents/Models/ListenEventWindowReport";
import type { ChatToolActivity } from "@/Application/Chat/Interfaces/ChatToolActivity";
import { cn } from "@/Views/Lib/Cn/cn";
import { ListenCardModel } from "@/Views/Models/Chat/Music/ListenCardModel";
import type { ListenCardFinding, ListenCardResult } from "@/Views/Models/Chat/Music/Types/ListenCardTypes";

export interface ListenToolCardProps
{
  readonly activity: ChatToolActivity;
  readonly onLoopRange?: (fromFrame: number, toFrame: number) => void;
}

export function ListenToolCard({ activity, onLoopRange }: ListenToolCardProps)
{
  const { t } = useTranslation("editor");
  const result = useMemo(() => ListenCardModel.from(activity.output), [activity.output]);
  const failed = activity.status === "failed" || activity.status === "conflict";
  const isRunning = activity.status === "running" || activity.status === "requested";
  let statusIcon = <TriangleAlert aria-hidden="true" className="h-3.5 w-3.5 text-destructive" />;

  if (isRunning) {
    statusIcon = <Loader2 aria-hidden="true" className="h-3.5 w-3.5 animate-spin" />;
  } else if (activity.status === "succeeded") {
    statusIcon = <Check aria-hidden="true" className="h-3.5 w-3.5 text-success" />;
  }

  const eventWindow = result?.eventWindow ?? null;
  const eventLine = eventWindow === null ? null : ListenEventWindowReport.summary(eventWindow).replace(/^ · /u, "");
  const rangeLabel = result?.range?.label ?? null;

  return (
    <div
      data-testid="listen-card"
      data-tool-status={activity.status}
      className={cn(
        "flex animate-in flex-col gap-2 rounded-lg border border-info/30 bg-muted/20 px-3 py-2 text-xs fade-in slide-in-from-bottom-1 duration-300 motion-reduce:animate-none",
        failed && "border-destructive/50",
      )}
    >
      <div className="flex items-center gap-1.5">
        <Eye aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
        <span className="shrink-0 font-mono font-medium">listen</span>
        {rangeLabel !== null && <span className="min-w-0 truncate text-muted-foreground">{rangeLabel}</span>}
        <span className="sr-only">{t(`chat.toolStatus.${activity.status}`, { defaultValue: activity.status })}</span>
        {statusIcon}
      </div>
      {failed && activity.detail !== null && activity.detail.length > 0 && <p className="break-words text-destructive" data-testid="listen-error">{activity.detail}</p>}
      {activity.preview !== null && activity.preview !== undefined && (
        <img
          data-testid="listen-strip"
          src={`data:${activity.preview.mediaType};base64,${activity.preview.dataBase64}`}
          alt={t("chat.listen.stripAlt", { subject: activity.preview.subject })}
          className="w-full rounded-md border bg-background"
        />
      )}
      {result !== null && result.findings.length > 0 && (
        <div className="flex flex-col gap-1.5" data-testid="listen-findings">
          {ListenCardModel.classes.map((className) => {
            const findings = ListenCardModel.group(result.findings, className);

            if (findings.length === 0) {
              return null;
            }

            return (
              <section key={className} data-testid={`listen-group-${className}`}>
                <h5 className="text-[0.7rem] font-medium uppercase tracking-wide text-muted-foreground">
                  {t(`chat.listen.classes.${className}`)}
                </h5>
                <ul className="flex flex-col">
                  {findings.map((finding, index) => <ListenFindingRow key={`${className}-${finding.id}-${index}`} finding={finding} result={result} onLoopRange={onLoopRange} />)}
                </ul>
              </section>
            );
          })}
        </div>
      )}
      {eventLine !== null && (
        <p className="font-mono text-[0.7rem] text-muted-foreground" data-testid="listen-event-window">
          {eventLine}
        </p>
      )}
    </div>
  );
}

function ListenFindingRow({
  finding,
  result,
  onLoopRange,
}: {
  readonly finding: ListenCardFinding;
  readonly result: ListenCardResult | null;
  readonly onLoopRange?: (fromFrame: number, toFrame: number) => void;
})
{
  const { t } = useTranslation("editor");
  const findingRange = finding.fromFrame !== null && finding.toFrame !== null ? { fromFrame: finding.fromFrame, toFrame: finding.toFrame } : null;
  const range = findingRange ?? result?.range ?? null;
  const confidence = finding.confidence === null ? null : `${Math.round(finding.confidence * 100)}%`;

  const content = (
    <>
      <span className="min-w-0 flex-1 text-left">{finding.evidence}</span>
      {confidence !== null && <span className="shrink-0 tabular-nums text-muted-foreground">{t("chat.listen.confidence", { value: confidence })}</span>}
    </>
  );

  if (onLoopRange === undefined || range === null) {
    return (
      <li data-testid="listen-finding" data-class={finding.className} className="flex items-baseline gap-2 rounded px-1 py-0.5">
        {content}
      </li>
    );
  }

  return (
    <li>
      <button
        type="button"
        data-testid="listen-finding"
        data-class={finding.className}
        aria-label={t("chat.listen.loopFinding", { evidence: finding.evidence })}
        title={t("chat.listen.loopHint")}
        className="group flex w-full items-baseline gap-2 rounded px-1 py-0.5 hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
        onClick={() => onLoopRange(range.fromFrame, range.toFrame)}
      >
        <Repeat aria-hidden="true" className="h-3 w-3 shrink-0 self-center text-muted-foreground opacity-0 group-hover:opacity-100" />
        {content}
      </button>
    </li>
  );
}
