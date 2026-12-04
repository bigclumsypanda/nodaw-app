import type { ThreadMessage, ThreadUserMessage } from "@assistant-ui/react";

import type { ChatAttachmentRef } from "@/Application/Chat/Interfaces/ChatAttachmentRef";
import { ChatAttachmentFactory } from "@/Application/Chat/Messages/ChatAttachmentFactory";
import { ChatAttachmentSanitizer } from "@/Application/Chat/Persistence/ChatAttachmentSanitizer";
import { PROJECT_CHAT_METADATA_KEY } from "../Config/ProjectChatMetadataConfig";
import type { ProjectChatAssistantMetadata } from "../Interfaces/ProjectChatAssistantMetadata";
import type { ProjectChatUserMetadata } from "../Interfaces/ProjectChatUserMetadata";

// Persisted metadata and live attachment parts are untrusted: re-validate them through the chat sanitizers.
export class ProjectChatMetadataReader
{
  static assistantMetadata(message: ThreadMessage): ProjectChatAssistantMetadata | undefined
  {
    const custom = ProjectChatMetadataReader.custom(message);

    return (custom[PROJECT_CHAT_METADATA_KEY] as { assistant?: ProjectChatAssistantMetadata } | undefined)?.assistant;
  }

  static userAttachments(message: ThreadUserMessage): readonly ChatAttachmentRef[]
  {
    const custom = ProjectChatMetadataReader.custom(message);
    const stored = (custom[PROJECT_CHAT_METADATA_KEY] as { user?: ProjectChatUserMetadata } | undefined)?.user;

    const fromStored = (stored?.attachments ?? [])
      .map((attachment) => ChatAttachmentSanitizer.sanitize(attachment))
      .filter((attachment): attachment is ChatAttachmentRef => attachment !== null);

    if (fromStored.length > 0) {
      return fromStored;
    }

    return ProjectChatMetadataReader.liveAttachments(message);
  }

  private static liveAttachments(message: ThreadUserMessage): readonly ChatAttachmentRef[]
  {
    const attachments: ChatAttachmentRef[] = [];

    for (const attachment of message.attachments) {
      for (const part of attachment.content) {
        if (part.type !== "image" && part.type !== "file") {
          continue;
        }

        const raw = (part.providerMetadata?.[PROJECT_CHAT_METADATA_KEY] as { attachment?: unknown } | undefined)?.attachment;

        if (part.type === "file") {
          const document = ChatAttachmentSanitizer.sanitize(raw);

          if (document !== null) {
            attachments.push(document);
          }

          continue;
        }

        attachments.push(
          ChatAttachmentSanitizer.sanitize(raw) ?? ChatAttachmentFactory.create({
            name: attachment.name,
            mediaType: attachment.contentType ?? "image/png",
            thumbnailDataUrl: part.image,
            modelDataUrl: part.image,
            status: "ready",
            errorCode: null,
          }),
        );
      }
    }

    return attachments;
  }

  private static custom(message: ThreadMessage): Record<string, unknown>
  {
    return message.metadata?.custom ?? {};
  }
}
