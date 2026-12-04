import type { ChatToolActivity } from "@/Application/Chat/Interfaces/ChatToolActivity";
import { ToolActivityCard } from "@/Views/Containers/Chat/ToolActivityCard";
import { MusicToolSummary } from "@/Views/Models/Chat/Music/MusicToolSummary";

export function MusicToolCard({
  activity,
  onUndo,
  onAudition,
  onAuditionBefore,
  onAuditionAfter,
}: {
  readonly activity: ChatToolActivity;
  readonly onUndo?: () => void;
  readonly onAudition?: () => void;
  readonly onAuditionBefore?: (revision: number | null) => void;
  readonly onAuditionAfter?: (revision: number | null) => void;
})
{
  const failed = activity.status === "failed" || activity.status === "conflict";
  const line = failed ? null : MusicToolSummary.line(activity);
  const summary = failed ? (activity.detail ?? activity.summary) : (line ?? activity.summary);

  return (
    <ToolActivityCard
      activity={activity}
      monoLabel
      summaryOverride={summary}
      {...(onUndo === undefined ? {} : { onUndo })}
      {...(onAudition === undefined ? {} : { onAudition })}
      {...(onAuditionBefore === undefined ? {} : { onAuditionBefore })}
      {...(onAuditionAfter === undefined ? {} : { onAuditionAfter })}
    />
  );
}
