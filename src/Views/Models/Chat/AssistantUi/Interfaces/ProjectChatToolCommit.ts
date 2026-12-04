import type { ChatToolActivity } from "@/Application/Chat/Interfaces/ChatToolActivity";

export interface ProjectChatToolCommit
{
  readonly toolCallId: string;
  readonly activity: ChatToolActivity;
}
