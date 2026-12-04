import { Check, CircleDashed, Eye, Hammer, Loader2, TriangleAlert } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import type { ChatToolActivity } from "@/Application/Chat/Interfaces/ChatToolActivity";
import { Image } from "@/Views/Components/Vendor/AssistantUi/image";
import { SHOW_AB_COMPARISON } from "@/Views/Config/AppConfig/Config/HiddenFeatures";
import { cn } from "@/Views/Lib/Cn/cn";

export function ToolActivityCard({
  activity,
  summaryOverride,
  monoLabel = false,
  onUndo,
  onAudition,
  onAuditionBefore,
  onAuditionAfter,
}: {
  readonly activity: ChatToolActivity;
  readonly summaryOverride?: string | null;
  readonly monoLabel?: boolean;
  readonly onUndo?: () => void;
  readonly onAudition?: () => void;
  readonly onAuditionBefore?: (revision: number | null) => void;
  readonly onAuditionAfter?: (revision: number | null) => void;
})
{
  const { t, i18n } = useTranslation("editor");
  const [expanded, setExpanded] = useState(false);
  const isMutation = activity.kind === "mutation";

  const failed = activity.status === "failed"
    || activity.status === "conflict"
    || activity.status === "cancelled";

  const summary = summaryOverride ?? activity.summary;
  const usesBeforeAfter = onAuditionBefore !== undefined || onAuditionAfter !== undefined;

  const labelSet = activity.status === "succeeded" ? "tools" : "toolsInProgress";

  const labelKey = `chat.${labelSet}.${activity.toolName}`;
  const label = i18n.exists(labelKey, { ns: "editor" }) ? t(labelKey) : activity.toolName;

  const showsDetail = (activity.input !== undefined && activity.input !== null)
    || (activity.output !== undefined && activity.output !== null)
    || activity.detail !== null
    || activity.affectedIds.length > 0;

  const hasInput = activity.input !== undefined && activity.input !== null;
  const hasOutput = activity.output !== undefined && activity.output !== null;
  const hasDetail = activity.detail !== null;
  const hasAffectedItems = activity.affectedIds.length > 0;
  let inputSection: string | null = null;

  if (hasInput && activity.input !== undefined && activity.input !== null) {
    inputSection = `${t("chat.toolInput")}\n${activity.input}`;
  }

  let outputSection: string | null = null;

  if (hasOutput && activity.output !== undefined && activity.output !== null) {
    outputSection = `${t("chat.toolOutput")}\n${activity.output}`;
  }

  let detailTextSection: string | null = null;

  if (hasDetail && activity.detail !== null) {
    detailTextSection = `${t("chat.toolDetail")}\n${activity.detail}`;
  }

  let affectedSection: string | null = null;

  if (hasAffectedItems) {
    affectedSection = t("chat.affectedLayers", {
      count: activity.affectedIds.length,
      names: activity.affectedIds.join(", "),
    });
  }

  const detailSections = [
    inputSection,
    outputSection,
    detailTextSection,
    affectedSection,
  ].filter((section): section is string => section !== null && section.length > 0);

  const isRunning = activity.status === "running";
  const isSucceeded = activity.status === "succeeded";
  const isRequested = activity.status === "requested";
  let statusIcon = <TriangleAlert aria-hidden="true" className="h-3.5 w-3.5 text-destructive" />;

  if (isRunning) {
    statusIcon = <Loader2 aria-hidden="true" className="h-3.5 w-3.5 animate-spin" />;
  } else if (isSucceeded) {
    statusIcon = <Check aria-hidden="true" className="h-3.5 w-3.5 text-success" />;
  } else if (isRequested) {
    statusIcon = <CircleDashed aria-hidden="true" className="h-3.5 w-3.5 text-muted-foreground" />;
  }

  const detailId = showsDetail === false ? undefined : `tool-detail-${activity.toolCallId}`;
  const toggleLabel = expanded ? t("chat.hideDetails") : t("chat.showDetails");

  const statusLabel = t(`chat.toolStatus.${activity.status}`, {
    defaultValue: activity.status,
  });

  return (
    <div
      data-testid={`tool-card-${activity.kind}`}
      data-tool-status={activity.status}
      className={cn(
        "flex animate-in flex-col gap-2 rounded-lg border bg-muted/20 px-3 py-2 text-xs fade-in slide-in-from-bottom-1 duration-300 motion-reduce:animate-none",
        isMutation ? "border-warning/40" : "border-info/30",
        failed && "border-destructive/50",
      )}
    >
      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
        {isMutation ? <Hammer aria-hidden="true" className="h-3.5 w-3.5 shrink-0" /> : <Eye aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />}
        <span className={cn("shrink-0 font-medium whitespace-nowrap", monoLabel && "font-mono")}>{label}</span>
        {summary !== null && summary.length > 0 && <span className="min-w-[8rem] flex-1 break-words text-muted-foreground" title={summary}>{summary}</span>}
        <span className="sr-only">{statusLabel}</span>
        {statusIcon}
        <span className="ml-auto flex shrink-0 items-center gap-1.5">
          {isMutation && activity.revision !== null && (
            <span className="text-muted-foreground">
              {t("chat.revision", { revision: activity.revision })}
            </span>
          )}
          {SHOW_AB_COMPARISON && isMutation && onAuditionBefore !== undefined && (
            <button
              type="button"
              aria-label={t("chat.playBeforeLabel")}
              title={t("chat.playBeforeHint")}
              className="rounded border px-1.5 py-0.5 font-medium hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
              onClick={() => onAuditionBefore(activity.revision)}
            >
              {t("chat.playBefore")}
            </button>
          )}
          {SHOW_AB_COMPARISON && isMutation && onAuditionAfter !== undefined && (
            <button
              type="button"
              aria-label={t("chat.playAfterLabel")}
              title={t("chat.playAfterHint")}
              className="rounded border px-1.5 py-0.5 font-medium hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
              onClick={() => onAuditionAfter(activity.revision)}
            >
              {t("chat.playAfter")}
            </button>
          )}
          {SHOW_AB_COMPARISON && isMutation && !usesBeforeAfter && onAudition !== undefined && (
            <button
              type="button"
              className="rounded border px-1.5 py-0.5 font-medium hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
              onClick={onAudition}
            >
              {t("chat.audition")}
            </button>
          )}
          {isMutation && activity.revision !== null && onUndo !== undefined && (
            <button
              type="button"
              className="rounded border px-1.5 py-0.5 font-medium hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
              onClick={onUndo}
            >
              {t("chat.undo")}
            </button>
          )}
          {showsDetail && (
            <button
              type="button"
              aria-expanded={expanded}
              aria-controls={detailId}
              aria-label={`${toggleLabel}: ${label}`}
              className="rounded px-1 py-0.5 text-muted-foreground underline-offset-2 hover:underline focus-visible:ring-2 focus-visible:ring-ring"
              onClick={() => setExpanded((value) => !value)}
            >
              {toggleLabel}
            </button>
          )}
        </span>
      </div>
      {activity.preview !== null && activity.preview !== undefined && (
        <figure className="max-w-sm" data-testid="tool-render-preview">
          <Image.Root variant="muted" size="full">
            <Image.Zoom
              src={`data:${activity.preview.mediaType};base64,${activity.preview.dataBase64}`}
              alt={t("chat.renderPreviewAlt", { subject: activity.preview.subject })}
            >
              <Image.Preview
                src={`data:${activity.preview.mediaType};base64,${activity.preview.dataBase64}`}
                alt={t("chat.renderPreviewAlt", { subject: activity.preview.subject })}
                className="max-h-64"
              />
            </Image.Zoom>
          </Image.Root>
          <figcaption className="mt-1 text-[0.7rem] text-muted-foreground">
            {t("chat.renderPreviewCaption", {
              subject: activity.preview.subject,
              width: activity.preview.width,
              height: activity.preview.height,
            })}
          </figcaption>
        </figure>
      )}
      {expanded && (
        <pre
          id={detailId}
          className="max-h-32 overflow-auto whitespace-pre-wrap break-words rounded bg-muted/60 p-1.5 font-mono text-[0.7rem] text-muted-foreground"
        >
          {detailSections.join("\n\n")}
        </pre>
      )}
    </div>
  );
}
