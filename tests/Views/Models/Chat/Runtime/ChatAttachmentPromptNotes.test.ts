import { describe, expect, it } from "vitest";

import type { ChatAttachmentRef } from "@/Application/Chat/Interfaces/ChatAttachmentRef";
import { ChatAttachmentPromptNotes } from "@/Views/Models/Chat/Runtime/ChatAttachmentPromptNotes";

function attachment(id: string, overrides: Partial<ChatAttachmentRef> = {}): ChatAttachmentRef
{
  return { id, name: `${id}.png`, mediaType: "image/png", sizeBytes: 1, width: 640, height: 480, thumbnailDataUrl: null, modelDataUrl: null, status: "ready", errorCode: null, ...overrides };
}

describe("ChatAttachmentPromptNotes", () => {
  it("keeps the chips as [Image #n] and ties each label to the project file it became", () => {
    const text = "Use :attachment[Image #2]{name=b} for the mood and :attachment[Document #1]{name=doc} for the form";
    const brief = attachment("doc", { name: "brief.md", mediaType: "text/markdown", documentText: "Blue hull.", width: null, height: null });
    const composed = ChatAttachmentPromptNotes.compose(text, [attachment("b"), brief]);

    expect(composed).toBe([
      "Use [Image #2] for the mood and [Document #1] for the form",
      "[Image #2] = project file b.png (picture, 640×480)",
      "[Document #1] = project file brief.md (document)",
    ].join("\n"));
  });

  it("puts documents under their label", () => {
    const brief = attachment("doc", { name: "brief.md", mediaType: "text/markdown", documentText: "Blue hull." });

    expect(ChatAttachmentPromptNotes.documents(":attachment[Document #1]{name=doc} use this", [brief])).toEqual(["[Document #1: brief.md]\nBlue hull."]);
  });
});
