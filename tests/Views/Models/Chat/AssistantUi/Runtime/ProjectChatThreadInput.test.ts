import type { ThreadUserMessage } from "@assistant-ui/react";
import { describe, expect, it } from "vitest";

import type { ChatUserMessage } from "@/Application/Chat/Interfaces/ChatUserMessage";
import { ChatAttachmentFactory } from "@/Application/Chat/Messages/ChatAttachmentFactory";
import { ProjectChatThreadInput } from "@/Views/Models/Chat/AssistantUi/Runtime/ProjectChatThreadInput";
import { ProjectChatTranscriptMapper } from "@/Views/Models/Chat/AssistantUi/Runtime/ProjectChatTranscriptMapper";
import { PiPromptBuilder } from "@/Views/Models/Chat/Runtime/PiPromptBuilder";

describe("document chat input", () => {
  it("sends the model derivative from a live image attachment", () => {
    const attachment = ChatAttachmentFactory.create({
      name: "sketch.png",
      mediaType: "image/png",
      thumbnailDataUrl: "data:image/jpeg;base64,dGh1bWI=",
      modelDataUrl: "data:image/jpeg;base64,bW9kZWw=",
    });

    const metadata: Record<string, string | number | null> = {
      id: attachment.id,
      name: attachment.name,
      mediaType: attachment.mediaType,
      sizeBytes: attachment.sizeBytes,
      width: attachment.width,
      height: attachment.height,
      thumbnailDataUrl: attachment.thumbnailDataUrl,
      modelDataUrl: attachment.modelDataUrl,
      documentText: attachment.documentText ?? null,
      status: attachment.status,
      errorCode: attachment.errorCode,
    };

    const message: ThreadUserMessage = {
      id: "live-user",
      role: "user",
      createdAt: new Date(0),
      content: [{ type: "text", text: "What is in this image?" }],
      attachments: [{
        id: attachment.id,
        type: "image",
        name: attachment.name,
        status: { type: "complete" },
        content: [{ type: "image", image: attachment.thumbnailDataUrl ?? "", providerMetadata: { nodaw: { attachment: metadata } } }],
      }],
      metadata: { custom: {} },
    };

    expect(ProjectChatThreadInput.userImages(message)).toEqual([{ mediaType: "image/jpeg", dataBase64: "bW9kZWw=" }]);
  });

  it("sends a document's text with its own message and names the project file in replayed history", () => {
    const document = ChatAttachmentFactory.create({ name: "brief.md", mediaType: "text/markdown", documentText: "Use a blue hull." });

    const message: ChatUserMessage = {
      id: "user-1",
      role: "user",
      text: "Read this brief",
      attachments: [document],
      createdAt: new Date(0).toISOString(),
    };

    const restored = ProjectChatTranscriptMapper.toThreadMessage(message);

    expect(ProjectChatThreadInput.userText(restored)).toContain("[Attached document: brief.md]\nUse a blue hull.");
    expect(PiPromptBuilder.history([message])[0]).toMatchObject({ text: "Read this brief\n[Attached: project file brief.md (document)]" });
  });
});
