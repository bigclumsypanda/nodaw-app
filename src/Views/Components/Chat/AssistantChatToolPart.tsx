import type { ToolCallMessagePartProps } from "@assistant-ui/react";

import { ToolFallback } from "@/Views/Components/Vendor/AssistantUi/tool-fallback.aui";
import type { ProjectChatArtifact } from "@/Views/Models/Chat/AssistantUi/Interfaces/ProjectChatArtifact";
import { ProjectChatToolPartCodec } from "@/Views/Models/Chat/AssistantUi/Runtime/ProjectChatToolPartCodec";
import { MusicToolSummary } from "@/Views/Models/Chat/Music/MusicToolSummary";
import { ToolActivityCard } from "../../Containers/Chat/ToolActivityCard";
import { ListenToolCard } from "./ListenToolCard";
import { MusicToolCard } from "./MusicToolCard";

export interface AssistantChatToolPartProps extends ToolCallMessagePartProps
{
  readonly onUndo?: () => void;
  readonly onAudition?: () => void;
  readonly onAuditionBefore?: (revision: number | null) => void;
  readonly onAuditionAfter?: (revision: number | null) => void;
  readonly onLoopRange?: (fromFrame: number, toFrame: number) => void;
}

export function AssistantChatToolPart(props: AssistantChatToolPartProps)
{
  const artifact = (props.artifact as ProjectChatArtifact | undefined)?.tool;
  const synthesized = artifact === undefined && MusicToolSummary.isMusicTool(props.toolName) ? ProjectChatToolPartCodec.toActivity(props) : undefined;
  const activity = artifact ?? synthesized;

  if (activity === undefined) {
    return <ToolFallback {...props} />;
  }

  if (activity.toolName === "listen") {
    return <ListenToolCard activity={activity} {...(props.onLoopRange === undefined ? {} : { onLoopRange: props.onLoopRange })} />;
  }

  if (MusicToolSummary.isMusicTool(activity.toolName)) {
    const mutation = activity.kind === "mutation";

    return (
      <MusicToolCard
        activity={activity}
        {...(mutation && props.onUndo !== undefined ? { onUndo: props.onUndo } : {})}
        {...(mutation && props.onAudition !== undefined ? { onAudition: props.onAudition } : {})}
        {...(mutation && props.onAuditionBefore !== undefined ? { onAuditionBefore: props.onAuditionBefore } : {})}
        {...(mutation && props.onAuditionAfter !== undefined ? { onAuditionAfter: props.onAuditionAfter } : {})}
      />
    );
  }

  const undo = activity.kind === "mutation" && activity.revision !== null ? props.onUndo : undefined;

  const audition = activity.kind === "mutation" ? props.onAudition : undefined;

  return (
    <ToolActivityCard
      activity={activity}
      {...(audition === undefined ? {} : { onAudition: audition })}
      {...(undo === undefined ? {} : { onUndo: undo })}
    />
  );
}
