import type { ChatAttachmentRef } from "@/Application/Chat/Interfaces/ChatAttachmentRef";

export interface ProjectChatUserMetadata
{
  readonly attachments: readonly ChatAttachmentRef[];
}
