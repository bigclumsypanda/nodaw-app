import type { ChatAttachmentRef } from "@/Application/Chat/Interfaces/ChatAttachmentRef";
import { AttachmentMentionLabels } from "@/Application/Chat/Mentions/Models/AttachmentMentionLabels";
import { MentionDirectiveCodec } from "@/Application/Chat/Mentions/Models/MentionDirectiveCodec";

export class ChatAttachmentPromptNotes
{
  static compose(text: string, attachments: readonly ChatAttachmentRef[]): string
  {
    const labels = AttachmentMentionLabels.of(text);
    const notes = attachments.map((attachment) => ChatAttachmentPromptNotes.note(attachment, labels.get(attachment.id)));

    return [MentionDirectiveCodec.toPlainText(text).trim(), ...notes].filter((part) => part.trim().length > 0).join("\n");
  }

  static documents(text: string, attachments: readonly ChatAttachmentRef[]): readonly string[]
  {
    const labels = AttachmentMentionLabels.of(text);

    return attachments.filter((attachment) => ChatAttachmentPromptNotes.isDocument(attachment)).map((attachment) => {
      const label = labels.get(attachment.id);
      const heading = label === undefined ? `[Attached document: ${attachment.name}]` : `[${label}: ${attachment.name}]`;

      return `${heading}\n${attachment.documentText ?? ""}`;
    });
  }

  private static note(attachment: ChatAttachmentRef, label: string | undefined): string
  {
    const size = attachment.width === null || attachment.height === null ? "" : `, ${attachment.width}×${attachment.height}`;
    const details = `project file ${attachment.name} (${ChatAttachmentPromptNotes.kind(attachment)}${size})`;

    return label === undefined ? `[Attached: ${details}]` : `[${label}] = ${details}`;
  }

  private static kind(attachment: ChatAttachmentRef): string
  {
    if (attachment.mediaType.startsWith("audio/")) {
      return "audio take; read_project_file gives its analyzed card";
    }

    return ChatAttachmentPromptNotes.isDocument(attachment) ? "document" : "picture";
  }

  private static isDocument(attachment: ChatAttachmentRef): boolean
  {
    return attachment.documentText !== undefined && attachment.documentText !== null && attachment.documentText.length > 0;
  }
}
