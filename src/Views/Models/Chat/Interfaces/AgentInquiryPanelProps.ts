import type { AgentInquiries } from "@/Application/Agents/Models/AgentInquiries";
import type { PlaybackSession } from "@/Application/Audio/Models/PlaybackSession";

export interface AgentInquiryPanelProps
{
  readonly inquiries: AgentInquiries;
  readonly session: Pick<PlaybackSession, "previewPlan" | "endPreview"> | null;
}
