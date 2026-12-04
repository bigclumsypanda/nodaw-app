import type { ChatModelRunResult, MessageStatus, ThreadAssistantMessagePart } from "@assistant-ui/react";

import type { AgentTurnReplay } from "@/Application/Agents/Interfaces/AgentTurnReplay";
import type { NoDawAgentRunResult } from "@/Application/Agents/Interfaces/NoDawAgentRunResult";
import type { NoDawAgentEvent } from "@/Application/Agents/Types/NoDawAgentEvent";
import type { ChatToolActivity } from "@/Application/Chat/Interfaces/ChatToolActivity";
import type { ProviderErrorDiagnostic } from "@/Application/Security/Interfaces/ProviderErrorDiagnostic";
import { PROJECT_CHAT_METADATA_KEY } from "../Config/ProjectChatMetadataConfig";
import { PROJECT_CHAT_TOOL_STATUS_BY_CATEGORY } from "../Config/ProjectChatToolStatusConfig";
import type { ProjectChatRunIdentity } from "../Interfaces/ProjectChatRunIdentity";
import { ProjectChatStreamTextBuffer } from "./ProjectChatStreamTextBuffer";
import { ProjectChatToolActivityTracker } from "./ProjectChatToolActivityTracker";
import { ProjectChatToolPartCodec } from "./ProjectChatToolPartCodec";
import { ProjectChatTurnUsage } from "./ProjectChatTurnUsage";

export class ProjectChatRunAccumulator
{
  private readonly identity: ProjectChatRunIdentity;
  private readonly parts: ThreadAssistantMessagePart[] = [];
  private readonly tools = new ProjectChatToolActivityTracker();
  private readonly committedOperationIds = new Set<string>();
  private readonly streamText = new ProjectChatStreamTextBuffer();
  private hasText = false;
  private status: MessageStatus = { type: "running" };
  private truncated = false;
  private error: ProviderErrorDiagnostic | null = null;
  private readonly usage = new ProjectChatTurnUsage();
  private replay: AgentTurnReplay | null = null;

  constructor(identity: ProjectChatRunIdentity)
  {
    this.identity = identity;
  }

  apply(event: NoDawAgentEvent): ChatModelRunResult
  {
    return this.applyAll([event]);
  }

  applyAll(events: readonly NoDawAgentEvent[]): ChatModelRunResult
  {
    for (const event of events) {
      this.fold(event);
    }

    return this.result();
  }

  finish(result: NoDawAgentRunResult): ChatModelRunResult
  {
    for (const operationId of result.committedOperationIds) {
      this.committedOperationIds.add(operationId);
    }

    this.truncated = result.truncated ?? this.truncated;
    this.status = ProjectChatRunAccumulator.terminalStatus(result.outcome);

    if (!this.hasText && result.finalText.length > 0) {
      this.appendText(result.finalText, Number.MAX_SAFE_INTEGER);
    }

    return this.result();
  }

  fail(diagnostic: ProviderErrorDiagnostic): ChatModelRunResult
  {
    this.status = { type: "incomplete", reason: "error" };
    this.error = diagnostic;

    return this.result();
  }

  private fold(event: NoDawAgentEvent): void
  {
    switch (event.type) {
      case "generation-started":
        this.status = { type: "running" };

        return;

      case "turn-replay":
        this.replay = event.replay;

        return;

      case "text-delta":
        this.appendText(event.delta, event.stepNumber);

        return;

      case "reasoning-delta":
        this.appendReasoning(event.delta, event.stepNumber);

        return;

      case "tool-call-delta":
        this.upsertTool(this.tools.delta(event.toolCallId, event.toolName, event.input ?? null));

        return;

      case "tool-requested":
        this.upsertTool(this.tools.start(event.toolCallId, event.toolName, event.input ?? null));

        return;

      case "tool-validation-failed":
        this.patchTool(event.toolCallId, (activity) => ({ ...activity, status: "failed", detail: event.reason }));

        return;

      case "tool-execution-started":
        this.patchTool(event.toolCallId, (activity) => ({ ...activity, status: "running" }));

        return;

      case "tool-result":
        this.patchTool(event.toolCallId, (activity) => ({
          ...activity,
          kind: event.category === "mutation" ? "mutation" : activity.kind,
          status: PROJECT_CHAT_TOOL_STATUS_BY_CATEGORY[event.category],
          summary: event.summary ?? activity.summary,
          output: event.output ?? activity.output,
          detail: event.message ?? activity.detail,
          durationMs: event.durationMs,
          preview: event.preview ?? activity.preview ?? null,
        }));

        return;

      case "project-revision-changed":
        this.recordCommit(event.toolName, event.operationId, event.revision, event.affectedIds ?? [], event.summary ?? null);

        return;

      case "usage-updated":
        this.usage.record(event.inputTokens, event.outputTokens);

        return;

      case "generation-completed":
        this.status = ProjectChatRunAccumulator.terminalStatus(event.outcome);
        this.truncated = event.truncated ?? false;
        this.usage.record(event.inputTokens, event.outputTokens);

        return;

      case "cancelled":
        this.status = { type: "incomplete", reason: "cancelled" };

        for (const operationId of event.committedOperationIds) {
          this.committedOperationIds.add(operationId);
        }

        return;

      case "provider-error":
        this.status = { type: "incomplete", reason: "error" };
        this.error = event.diagnostic;

        return;
    }
  }

  private result(): ChatModelRunResult
  {
    this.streamText.flush(this.parts);

    return {
      content: [...this.parts],
      status: this.status,
      metadata: {
        custom: {
          [PROJECT_CHAT_METADATA_KEY]: {
            assistant: {
              ...this.identity,
              runId: null,
              truncated: this.truncated,
              committedOperationIds: [...this.committedOperationIds],
              error: this.error,
              ...(this.replay === null ? {} : { replay: this.replay }),
            },
          },
          ...(this.usage.value === null ? {} : { usage: this.usage.value }),
        },
      },
    };
  }

  private appendText(delta: string, step: number): void
  {
    this.hasText = true;
    this.streamText.append(this.parts, "text", delta, step);
  }

  private appendReasoning(delta: string, step: number): void
  {
    this.streamText.append(this.parts, "reasoning", delta, step);
  }

  private pushTool(activity: ChatToolActivity): void
  {
    this.parts.push(ProjectChatToolPartCodec.toPart(activity, ProjectChatRunAccumulator.isSettled(activity)));
  }

  private upsertTool(activity: ChatToolActivity): void
  {
    if (this.parts.some((part) => part.type === "tool-call" && part.toolCallId === activity.toolCallId)) {
      this.replaceToolPart(activity);
    } else {
      this.pushTool(activity);
    }
  }

  private patchTool(toolCallId: string, patch: (activity: ChatToolActivity) => ChatToolActivity): void
  {
    const activity = this.tools.update(toolCallId, patch);

    if (activity !== undefined) {
      this.replaceToolPart(activity);
    }
  }

  private recordCommit(toolName: string, operationId: string, revision: number, affectedIds: readonly string[], summary: string | null): void
  {
    this.committedOperationIds.add(operationId);
    const commit = this.tools.commit(toolName, operationId, revision, affectedIds, summary);

    if (commit !== null) {
      this.replaceToolPart(commit.activity);
    }
  }

  private replaceToolPart(activity: ChatToolActivity): void
  {
    const index = this.parts.findIndex((part) => part.type === "tool-call" && part.toolCallId === activity.toolCallId);

    if (index !== -1) {
      this.parts[index] = ProjectChatToolPartCodec.toPart(activity, ProjectChatRunAccumulator.isSettled(activity));
    }
  }

  private static isSettled(activity: ChatToolActivity): boolean
  {
    return activity.status !== "requested" && activity.status !== "running";
  }

  private static terminalStatus(outcome: NoDawAgentRunResult["outcome"]): MessageStatus
  {
    if (outcome === "completed" || outcome === "step-limit") {
      return { type: "complete", reason: "stop" };
    }

    if (outcome === "cancelled") {
      return { type: "incomplete", reason: "cancelled" };
    }

    return { type: "incomplete", reason: "error" };
  }
}
