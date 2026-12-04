// @vitest-environment jsdom
import { AssistantRuntimeProvider, type ChatModelAdapter, useAui, useLocalRuntime } from "@assistant-ui/react";
import { render, waitFor } from "@testing-library/react";
import { useEffect, useRef } from "react";
import { describe, expect, it } from "vitest";

import type { WorkspaceFileUpload } from "@/Application/Projects/Workspace/Interfaces/WorkspaceFileUpload";
import { ProjectChatAttachmentAdapter } from "@/Views/Models/Chat/AssistantUi/Runtime/ProjectChatAttachmentAdapter";
import { ProjectChatThreadInput } from "@/Views/Models/Chat/AssistantUi/Runtime/ProjectChatThreadInput";

describe("ProjectChatAttachmentAdapter", () => {
  it("delivers an attached text document to the model input without a binary file payload", async () => {
    let modelPrompt = "";
    let sentMessage = "";

    const model: ChatModelAdapter = {
      async *run({ messages })
      {
        const user = messages.at(-1);

        if (user !== undefined) {
          modelPrompt = ProjectChatThreadInput.userText(user);
          sentMessage = JSON.stringify(user);
        }

        await Promise.resolve();

        yield { content: [], status: { type: "complete", reason: "stop" } };
      },
    };

    function SendDocument()
    {
      const aui = useAui();
      const started = useRef(false);

      useEffect(() => {
        if (started.current) {
          return;
        }

        started.current = true;
        const file = new File(["Use a blue hull."], "brief.txt", { type: "text/plain" });
        Object.defineProperty(file, "arrayBuffer", { value: () => Promise.resolve(new TextEncoder().encode("Use a blue hull.").buffer) });
        void aui.composer.addAttachment(file).then(() => aui.composer.send());
      }, [aui]);

      return null;
    }

    function Harness()
    {
      const runtime = useLocalRuntime(model, { adapters: { attachments: new ProjectChatAttachmentAdapter() } });

      return (
        <AssistantRuntimeProvider runtime={runtime}>
          <SendDocument />
        </AssistantRuntimeProvider>
      );
    }

    render(<Harness />);

    await waitFor(() => expect(modelPrompt, sentMessage).toContain("[Attached document: brief.txt]\nUse a blue hull."));
  });

  it("puts every attachment into the project's files and names it as the Files panel does", async () => {
    const uploads: WorkspaceFileUpload[] = [];

    const adapter = new ProjectChatAttachmentAdapter({
      add: (upload) => {
        uploads.push(upload);

        return Promise.resolve({ id: "f2", name: "brief (2).txt", mediaType: "text/plain", sizeBytes: upload.bytes.length, sha256: "a".repeat(64), addedAt: "now" });
      },
    });

    const file = new File(["Use a blue hull."], "brief.txt", { type: "text/plain" });

    Object.defineProperty(file, "arrayBuffer", { value: () => Promise.resolve(new TextEncoder().encode("Use a blue hull.").buffer) });

    const attachment = await adapter.add({ file });

    expect(attachment.name).toBe("brief (2).txt");
    expect(uploads.map((upload) => [upload.name, new TextDecoder().decode(upload.bytes)])).toEqual([["brief.txt", "Use a blue hull."]]);
  });
});
