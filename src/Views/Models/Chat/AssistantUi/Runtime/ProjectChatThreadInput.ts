import type { ThreadMessage } from "@assistant-ui/react";

import type { PiImageAttachment } from "@/Application/Agents/Pi/Types/PiImageAttachment";
import { ChatAttachmentPromptNotes } from "../../Runtime/ChatAttachmentPromptNotes";
import { PROJECT_CHAT_METADATA_KEY } from "../Config/ProjectChatMetadataConfig";
import { IMAGE_DATA_URL } from "../Config/ProjectChatThreadInputConfig";
import type { ProjectChatAttachmentMetadata } from "../Interfaces/ProjectChatAttachmentMetadata";
import { ProjectChatMetadataReader } from "./ProjectChatMetadataReader";

// No path or original file byte may ever reach the Pi run.
export class ProjectChatThreadInput
{
  static userText(message: ThreadMessage): string
  {
    const text = message.content.filter((part) => part.type === "text").map((part) => part.text).join("").trim();
    const documents = message.role === "user" ? ChatAttachmentPromptNotes.documents(text, ProjectChatMetadataReader.userAttachments(message)) : [];
    const prompt = [text, ...documents].filter((part) => part.length > 0).join("\n\n");

    return prompt.length > 0 ? prompt : " ";
  }

  static userImages(message: ThreadMessage): readonly PiImageAttachment[]
  {
    if (message.role !== "user") {
      return [];
    }

    const attachments = ProjectChatMetadataReader.userAttachments(message);
    const images: PiImageAttachment[] = [];

    for (const attachment of attachments) {
      const match = attachment.modelDataUrl === null ? null : IMAGE_DATA_URL.exec(attachment.modelDataUrl);

      if (match?.[1] !== undefined && match[2] !== undefined) {
        images.push({ mediaType: match[1], dataBase64: match[2] });
      }
    }

    if (attachments.length > 0) {
      return images;
    }

    for (const part of message.content) {
      if (part.type !== "image") {
        continue;
      }

      const metadata = (part.providerMetadata?.[PROJECT_CHAT_METADATA_KEY] as ProjectChatAttachmentMetadata | undefined)?.attachment;
      const source = metadata?.modelDataUrl ?? part.image;
      const match = IMAGE_DATA_URL.exec(source);

      if (match?.[1] !== undefined && match[2] !== undefined) {
        images.push({ mediaType: match[1], dataBase64: match[2] });
      }
    }

    return images;
  }
}
