import type { AgentEvent } from "@earendil-works/pi-agent-core";
import { fauxAssistantMessage, fauxToolCall } from "@earendil-works/pi-ai/providers/faux";
import { describe, expect, it } from "vitest";

import { PiAgentEventMapper } from "@/Application/Agents/Pi/Models/PiAgentEventMapper";
import { PiRunTracker } from "@/Application/Agents/Pi/Models/PiRunTracker";

function toolCallUpdate(): AgentEvent
{
  const partial = fauxAssistantMessage(fauxToolCall("read_document", { layerId: "x" }, { id: "call-1" }), { stopReason: "toolUse" });

  return {
    type: "message_update",
    message: partial,
    assistantMessageEvent: { type: "toolcall_delta", contentIndex: 0, delta: "{}", partial },
  };
}

describe("PiAgentEventMapper streaming tool calls", () => {
  it("maps a streamed tool call to a tool-call-delta before execution", () => {
    const tracker = new PiRunTracker(8);

    const events = PiAgentEventMapper.map(toolCallUpdate(), tracker);

    expect(events).toEqual([{
      type: "tool-call-delta",
      toolCallId: "call-1",
      toolName: "read_document",
      input: '{"layerId":"x"}',
    }]);
  });

  it("ignores a tool call whose content block is missing", () => {
    const partial = fauxAssistantMessage("hello");

    const event = {
      type: "message_update",
      message: partial,
      assistantMessageEvent: { type: "toolcall_delta", contentIndex: 3, delta: "{}", partial },
    } as AgentEvent;

    expect(PiAgentEventMapper.map(event, new PiRunTracker(8))).toEqual([]);
  });
});

function finished(input: number, cacheRead: number, output: number): AgentEvent
{
  const message = fauxAssistantMessage("done");

  return {
    type: "message_end",
    message: { ...message, usage: { ...message.usage, input, cacheRead, cacheWrite: 0, output, totalTokens: input + cacheRead + output } },
  };
}

describe("PiAgentEventMapper usage", () => {
  it("reports each request's full prompt and output as it finishes", () => {
    const tracker = new PiRunTracker(8);

    expect(PiAgentEventMapper.map(finished(23_209, 0, 80), tracker)).toEqual([{ type: "usage", inputTokens: 23_209, outputTokens: 80 }]);
    expect(PiAgentEventMapper.map(finished(207, 23_288, 54), tracker)).toEqual([{ type: "usage", inputTokens: 23_495, outputTokens: 54 }]);
  });

  it("takes a request without usage for no reading and completes with the last reported one", () => {
    const tracker = new PiRunTracker(8);

    PiAgentEventMapper.map(finished(1_000, 500, 40), tracker);

    expect(PiAgentEventMapper.map(finished(0, 0, 0), tracker)).toEqual([]);

    expect(PiAgentEventMapper.map({ type: "agent_end", messages: [] }, tracker)).toEqual([
      expect.objectContaining({ type: "completed", inputTokens: 1_500, outputTokens: 40 }),
    ]);
  });
});
