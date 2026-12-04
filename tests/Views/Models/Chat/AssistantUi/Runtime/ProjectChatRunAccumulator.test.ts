import { fromThreadMessageLike, type ThreadAssistantMessage } from "@assistant-ui/react";
import { describe, expect, it } from "vitest";

import type { NoDawAgentRunResult } from "@/Application/Agents/Interfaces/NoDawAgentRunResult";
import type { NoDawAgentEvent } from "@/Application/Agents/Types/NoDawAgentEvent";
import { ScopedChatStore } from "@/Application/Chat/Persistence/ScopedChatStore";
import { DatabaseServiceFactory } from "@/Application/Persistence/Database/DatabaseServiceFactory";
import type { ProviderErrorDiagnostic } from "@/Application/Security/Interfaces/ProviderErrorDiagnostic";
import { MockNativeBridge } from "@/Infrastructure/Native/Mock/Models/MockNativeBridge";
import { ProjectChatRunAccumulator } from "@/Views/Models/Chat/AssistantUi/Runtime/ProjectChatRunAccumulator";
import { ProjectChatTranscriptMapper } from "@/Views/Models/Chat/AssistantUi/Runtime/ProjectChatTranscriptMapper";

const IDENTITY = { documentId: "doc-1", chatId: "chat-1", profileId: "p1", modelId: "m1" };

function base(): Omit<NoDawAgentEvent, "type">
{
  return {
    agentId: "nodaw-assistant",
    mode: "music-assistant",
    contextKey: "document:doc-1/chat:chat-1",
    turnId: "turn-1",
  };
}

function text(event: string): NoDawAgentEvent
{
  return { ...base(), type: "text-delta", stepNumber: 1, delta: event };
}

function reasoning(delta: string): NoDawAgentEvent
{
  return { ...base(), type: "reasoning-delta", stepNumber: 1, delta };
}

describe("ProjectChatRunAccumulator", () => {
  it("keeps the turn as the model saw it with the reply, and the chat store gives it back for the next turn", async () => {
    const replay = { messages: [{ role: "user", content: [{ type: "text", text: "hi" }] }, { role: "assistant", content: [{ type: "text", text: "hello" }], stopReason: "stop" }] };
    const accumulator = new ProjectChatRunAccumulator(IDENTITY);

    accumulator.apply(text("hello"));
    const result = accumulator.apply({ ...base(), type: "turn-replay", replay });
    const message = fromThreadMessageLike({ role: "assistant", content: [{ type: "text", text: "hello" }], metadata: result.metadata ?? {} }, "a1", { type: "complete", reason: "stop" });
    const persisted = ProjectChatTranscriptMapper.toPersistedAssistant(message as ThreadAssistantMessage, IDENTITY);

    const persistence = DatabaseServiceFactory.create(new MockNativeBridge());

    await persistence.init();

    const store = new ScopedChatStore(persistence.chat);
    const session = await store.createChat({ projectId: "doc-1" });

    await store.appendAssistantMessage(session, persisted);

    const [read] = await store.listMessages(session.id);

    expect(read?.role === "assistant" ? read.replay : null).toEqual(replay);
    await persistence.close();
  });

  it("merges streamed text deltas into one cumulative part", () => {
    const accumulator = new ProjectChatRunAccumulator(IDENTITY);

    accumulator.apply(text("he"));
    const result = accumulator.apply(text("llo"));

    expect(result.content).toHaveLength(1);
    expect(result.content?.[0]).toMatchObject({ type: "text", text: "hello" });
  });

  it("keeps reasoning and text as separate ordered parts", () => {
    const accumulator = new ProjectChatRunAccumulator(IDENTITY);

    accumulator.apply({ ...base(), type: "reasoning-delta", stepNumber: 1, delta: "why" });
    const result = accumulator.apply(text("answer"));

    expect(result.content?.map((part) => part.type)).toEqual(["reasoning", "text"]);
  });

  it("keeps one reasoning and one text part when a provider interleaves their deltas, and starts new parts on a new step", () => {
    const accumulator = new ProjectChatRunAccumulator(IDENTITY);

    accumulator.apply(reasoning("plan"));
    accumulator.apply(text("Г"));
    accumulator.apply(reasoning(" Let me write."));

    const reply = accumulator.apply(text("отово."));

    expect(reply.content?.map((part) => [part.type, "text" in part ? part.text : ""])).toEqual([["reasoning", "plan Let me write."], ["text", "Готово."]]);

    const next = accumulator.apply({ ...base(), type: "text-delta", stepNumber: 2, delta: "Next step." });

    expect(next.content?.map((part) => part.type)).toEqual(["reasoning", "text", "text"]);
  });

  it("shows long reasoning in full without a length marker", () => {
    const accumulator = new ProjectChatRunAccumulator(IDENTITY);
    const chunk = "thinking step by step. ".repeat(100);
    let result = accumulator.apply(reasoning(chunk));

    for (let index = 0; index < 40; index++) {
      result = accumulator.apply(reasoning(chunk));
    }

    expect(result.content?.[0]).toMatchObject({ type: "reasoning", text: chunk.repeat(41) });
  });

  it("folds a burst of events into one snapshot equal to applying them one by one", () => {
    const burst = [reasoning("plan"), reasoning(" more"), text("he"), text("llo")];
    const oneByOne = new ProjectChatRunAccumulator(IDENTITY);
    let expected = oneByOne.apply(burst[0] ?? text(""));

    for (const event of burst.slice(1)) {
      expected = oneByOne.apply(event);
    }

    const batched = new ProjectChatRunAccumulator(IDENTITY).applyAll(burst);

    expect(batched.content).toEqual(expected.content);
    expect(batched.content).toMatchObject([{ type: "reasoning", text: "plan more" }, { type: "text", text: "hello" }]);
  });

  it("neutralizes unsafe content split across streamed deltas", () => {
    const accumulator = new ProjectChatRunAccumulator(IDENTITY);

    accumulator.apply(text("look <sv"));
    const result = accumulator.apply(text('g viewBox="0 0 1 1"><path d="M0 0"/></svg> done'));
    const part = result.content?.[0];

    expect(part?.type === "text" ? part.text : "").not.toContain("<svg");
  });

  it("renders a remote MCP tool call as a generic fallback tool part", () => {
    const accumulator = new ProjectChatRunAccumulator(IDENTITY);

    accumulator.apply({ ...base(), type: "tool-requested", stepNumber: 1, toolName: "mcp_taskboard_list_tasks", toolCallId: "mcp-1", input: '{"q":"x"}' });
    accumulator.apply({ ...base(), type: "tool-execution-started", stepNumber: 1, toolName: "mcp_taskboard_list_tasks", toolCallId: "mcp-1" });

    const result = accumulator.apply({
      ...base(),
      type: "tool-result",
      stepNumber: 1,
      toolName: "mcp_taskboard_list_tasks",
      toolCallId: "mcp-1",
      category: "read",
      durationMs: 0,
      summary: "TaskBoard: list_tasks",
      output: "ok",
    });

    expect(result.content).toHaveLength(1);

    expect(result.content?.[0]).toMatchObject({
      type: "tool-call",
      toolName: "mcp_taskboard_list_tasks",
      args: { q: "x" },
      result: "ok",
      artifact: { tool: { kind: "read" } },
    });
  });

  it("shows a streamed tool call before execution and reuses the same part at execution", () => {
    const accumulator = new ProjectChatRunAccumulator(IDENTITY);

    const streamed = accumulator.apply({ ...base(), type: "tool-call-delta", stepNumber: 1, toolName: "read_document", toolCallId: "call-9", input: '{"layerId":"x"' });
    expect(streamed.content).toHaveLength(1);
    expect(streamed.content?.[0]).toMatchObject({ type: "tool-call", toolName: "read_document", toolCallId: "call-9" });
    expect(streamed.content?.[0]).not.toHaveProperty("result");

    accumulator.apply({ ...base(), type: "tool-requested", stepNumber: 1, toolName: "read_document", toolCallId: "call-9", input: '{"layerId":"x"}' });
    accumulator.apply({ ...base(), type: "tool-execution-started", stepNumber: 1, toolName: "read_document", toolCallId: "call-9" });

    const settled = accumulator.apply({
      ...base(),
      type: "tool-result",
      stepNumber: 1,
      toolName: "read_document",
      toolCallId: "call-9",
      category: "read",
      durationMs: 3,
      summary: "read layer x",
    });

    expect(settled.content).toHaveLength(1);
    expect(settled.content?.[0]).toMatchObject({ type: "tool-call", toolCallId: "call-9", result: "read layer x" });
  });

  it("updates one tool-call part across requested/result and records commits", () => {
    const accumulator = new ProjectChatRunAccumulator(IDENTITY);

    accumulator.apply({ ...base(), type: "tool-requested", stepNumber: 1, toolName: "update_layer_attributes", toolCallId: "call-1", input: "{}" });

    accumulator.apply({
      ...base(),
      type: "tool-result",
      stepNumber: 1,
      toolName: "update_layer_attributes",
      toolCallId: "call-1",
      category: "mutation",
      durationMs: 5,
      summary: "recolored",
    });

    const result = accumulator.apply({
      ...base(),
      type: "project-revision-changed",
      toolName: "update_layer_attributes",
      operationId: "op-1",
      previousRevision: 1,
      revision: 2,
      affectedIds: ["layer-a"],
    });

    const parts = result.content ?? [];

    expect(parts).toHaveLength(1);
    const tool = parts[0] as Extract<(typeof parts)[number], { type: "tool-call" }>;

    expect(tool.toolCallId).toBe("call-1");
    expect(tool.artifact).toMatchObject({ tool: { operationId: "op-1", revision: 2, affectedIds: ["layer-a"] } });
    expect(tool.isError).toBe(false);
    const custom = result.metadata?.custom?.["nodaw"] as { assistant?: { committedOperationIds: readonly string[] } } | undefined;

    expect(custom?.assistant?.committedOperationIds).toEqual(["op-1"]);
  });

  it("keeps the rendered layer preview and publishes provider token usage", () => {
    const accumulator = new ProjectChatRunAccumulator(IDENTITY);

    accumulator.apply({ ...base(), type: "tool-requested", stepNumber: 1, toolName: "render_layer", toolCallId: "render-1" });

    const rendered = accumulator.apply({
      ...base(),
      type: "tool-result",
      stepNumber: 1,
      toolName: "render_layer",
      toolCallId: "render-1",
      category: "read",
      durationMs: 8,
      preview: { mediaType: "image/png", dataBase64: "iVBORw0KGgo=", width: 320, height: 180, subject: "hero" },
    });

    expect(rendered.content?.[0]).toMatchObject({
      type: "tool-call",
      artifact: { tool: { preview: { subject: "hero", width: 320, height: 180 } } },
    });

    const completed = accumulator.apply({
      ...base(),
      type: "generation-completed",
      outcome: "completed",
      finalText: "",
      steps: 1,
      toolCalls: 1,
      inputTokens: 1_200,
      outputTokens: 80,
    });

    expect(completed.metadata?.custom?.["usage"]).toEqual({ inputTokens: 1_200, outputTokens: 80, totalTokens: 1_280 });
  });

  it("publishes the context after every request and keeps it when the turn fails", () => {
    const accumulator = new ProjectChatRunAccumulator(IDENTITY);

    const first = accumulator.apply({ ...base(), type: "usage-updated", inputTokens: 23_209, outputTokens: 80 });

    expect(first.metadata?.custom?.["usage"]).toEqual({ inputTokens: 23_209, outputTokens: 80, totalTokens: 23_289 });

    accumulator.apply({ ...base(), type: "usage-updated", inputTokens: 30_046, outputTokens: 48 });
    accumulator.apply({ ...base(), type: "usage-updated", inputTokens: 176, outputTokens: 48 });

    const failed = accumulator.apply({
      ...base(),
      type: "provider-error",
      diagnostic: { message: "image input is not supported", code: "unknown", retryable: false, requestHeaders: {} },
    });

    expect(failed.metadata?.custom?.["usage"]).toEqual({ inputTokens: 30_046, outputTokens: 48, totalTokens: 30_094 });
  });

  it("publishes no usage for a provider that reports none", () => {
    const accumulator = new ProjectChatRunAccumulator(IDENTITY);

    const completed = accumulator.apply({ ...base(), type: "generation-completed", outcome: "completed", finalText: "", steps: 1, toolCalls: 0, inputTokens: 0, outputTokens: 0 });

    expect(completed.metadata?.custom?.["usage"]).toBeUndefined();
  });

  it("marks canceled turns and provider errors terminally", () => {
    const accumulator = new ProjectChatRunAccumulator(IDENTITY);
    const cancelled = accumulator.apply({ ...base(), type: "cancelled", committedOperationIds: ["op-9"] });

    expect(cancelled.status).toMatchObject({ type: "incomplete", reason: "cancelled" });

    const diagnostic: ProviderErrorDiagnostic = {
      message: "auth failed",
      code: "authentication",
      retryable: false,
      requestHeaders: {},
    };

    const failed = accumulator.apply({ ...base(), type: "provider-error", diagnostic });

    expect(failed.status).toMatchObject({ type: "incomplete", reason: "error" });
    const custom = failed.metadata?.custom?.["nodaw"] as { assistant?: { error: ProviderErrorDiagnostic | null } } | undefined;

    expect(custom?.assistant?.error?.message).toBe("auth failed");
  });

  it("folds the runner result into the final message state", () => {
    const accumulator = new ProjectChatRunAccumulator(IDENTITY);

    const result: NoDawAgentRunResult = {
      outcome: "completed",
      finalText: "final answer",
      steps: [],
      committedOperationIds: ["op-2"],
      eventsDelivered: 1,
      truncated: true,
    };

    const runResult = accumulator.finish(result);
    const custom = runResult.metadata?.custom?.["nodaw"] as { assistant?: { committedOperationIds: readonly string[]; truncated: boolean } } | undefined;

    expect(runResult.content?.[0]).toMatchObject({ type: "text", text: "final answer" });
    expect(runResult.status).toMatchObject({ type: "complete" });
    expect(custom?.assistant?.committedOperationIds).toEqual(["op-2"]);
    expect(custom?.assistant?.truncated).toBe(true);
  });
});
