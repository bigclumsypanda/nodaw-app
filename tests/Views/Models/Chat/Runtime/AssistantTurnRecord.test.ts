import { describe, expect, it } from "vitest";

import type { ChatAssistantMessage } from "@/Application/Chat/Interfaces/ChatAssistantMessage";
import type { ChatToolActivity } from "@/Application/Chat/Interfaces/ChatToolActivity";
import { AssistantTurnRecord } from "@/Views/Models/Chat/Runtime/AssistantTurnRecord";

function tool(overrides: Partial<ChatToolActivity> & Pick<ChatToolActivity, "toolName" | "kind">): ChatToolActivity
{
  return {
    toolCallId: `call-${overrides.toolName}-${Math.random()}`,
    status: "succeeded",
    summary: null,
    detail: null,
    revision: null,
    operationId: null,
    durationMs: 1,
    affectedIds: [],
    ...overrides,
  };
}

function assistant(overrides: Partial<ChatAssistantMessage> = {}): ChatAssistantMessage
{
  return {
    id: "a-1",
    role: "assistant",
    text: "",
    reasoning: "",
    blocks: [],
    status: "complete",
    truncated: false,
    runId: null,
    documentId: "pack-1",
    chatId: "chat-1",
    profileId: null,
    modelId: null,
    tools: [],
    error: null,
    committedOperationIds: [],
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

describe("AssistantTurnRecord", () => {
  it("returns null for a clean text-only turn", () => {
    expect(AssistantTurnRecord.describe(assistant({ text: "Done." }))).toBeNull();
  });

  it("records committed changes, grouped reads and a user stop", () => {
    const record = AssistantTurnRecord.describe(assistant({
      status: "cancelled",
      tools: [
        tool({ toolName: "get_layer", kind: "read" }),
        tool({ toolName: "get_layer", kind: "read" }),
        tool({ toolName: "create_layer", kind: "mutation", summary: "Added smoke (revision 3)" }),
        tool({ toolName: "replace_layer", kind: "mutation", status: "failed", summary: "never landed" }),
      ],
    }));

    expect(record).toBe([
      "<turn-record>",
      "NoDAW log of your previous turn (written by the app, not by the user; never write one yourself):",
      "- Changed: Added smoke (revision 3)",
      "- Read: get_layer ×2",
      "- Failed: replace_layer",
      "- The user stopped this turn before it finished; changes already made stay in the document.",
      "</turn-record>",
    ].join("\n"));
  });

  it("explains a failed turn with a bounded single-line error", () => {
    const record = AssistantTurnRecord.describe(assistant({
      status: "error",
      error: { message: "provider\nunavailable", code: "network", requestHeaders: {}, retryable: true },
    }));

    expect(record).toContain("- This turn ended with an error: provider unavailable");
  });

  it("removes a record the model wrote into its reply, also while it is still streaming", () => {
    const echoed = "Lead moved up an octave.\n<turn-record> NoDAW log of this turn: - Changed: write_tracks </turn-record>";

    expect(AssistantTurnRecord.withoutEcho(echoed)).toBe("Lead moved up an octave.");
    expect(AssistantTurnRecord.withoutEcho("Done.\n\n<turn-record>\n- Changed: set_mix")).toBe("Done.");
    expect(AssistantTurnRecord.withoutEcho("A <turn-record>x</turn-record> and <turn-record>y</turn-record> end")).toBe("A and end");
    expect(AssistantTurnRecord.withoutEcho("Plain reply.")).toBe("Plain reply.");
  });
});
