import { fromThreadMessageLike, generateId, type MessageStatus, type ThreadAssistantMessage, type ThreadMessage, type ThreadMessageLike, type ThreadUserMessage } from "@assistant-ui/react";

import type { ChatAssistantMessage } from "@/Application/Chat/Interfaces/ChatAssistantMessage";
import type { ChatTokenUsage } from "@/Application/Chat/Interfaces/ChatTokenUsage";
import type { ChatToolActivity } from "@/Application/Chat/Interfaces/ChatToolActivity";
import type { ChatUserMessage } from "@/Application/Chat/Interfaces/ChatUserMessage";
import { ChatAssistantTimeline } from "@/Application/Chat/Messages/ChatAssistantTimeline";
import { ChatClock } from "@/Application/Chat/Persistence/ChatClock";
import type { ChatAssistantBlock } from "@/Application/Chat/Types/ChatAssistantBlock";
import type { ChatAssistantStatus } from "@/Application/Chat/Types/ChatAssistantStatus";
import type { ChatMessage } from "@/Application/Chat/Types/ChatMessage";
import { AssistantTurnRecord } from "../../Runtime/AssistantTurnRecord";
import { PROJECT_CHAT_METADATA_KEY } from "../Config/ProjectChatMetadataConfig";
import type { ProjectChatAssistantContext } from "../Interfaces/ProjectChatAssistantContext";
import type { ProjectChatAssistantMetadata } from "../Interfaces/ProjectChatAssistantMetadata";
import type { ProjectChatThreadContentPart } from "../Types/ProjectChatThreadContent";
import { ProjectChatMetadataReader } from "./ProjectChatMetadataReader";
import { ProjectChatToolPartCodec } from "./ProjectChatToolPartCodec";

export class ProjectChatTranscriptMapper
{
  static toThreadMessage(message: ChatMessage): ThreadMessage
  {
    const like = message.role === "user" ? ProjectChatTranscriptMapper.userLike(message) : ProjectChatTranscriptMapper.assistantLike(message);

    return fromThreadMessageLike(like, message.id, { type: "complete", reason: "stop" });
  }

  static toPersistedAssistant(message: ThreadAssistantMessage, context: ProjectChatAssistantContext): ChatAssistantMessage
  {
    const blocks: ChatAssistantBlock[] = [];
    const tools: ChatToolActivity[] = [];
    let text = "";
    let reasoning = "";

    for (const part of message.content) {
      if (part.type === "text") {
        text += part.text;
        blocks.push({ type: "text", id: generateId(), text: part.text });

        continue;
      }

      if (part.type === "reasoning") {
        reasoning += part.text;
        blocks.push({ type: "reasoning", id: generateId(), text: part.text });

        continue;
      }

      if (part.type === "tool-call") {
        tools.push(ProjectChatToolPartCodec.toActivity(part));
        blocks.push({ type: "tool", id: generateId(), toolCallId: part.toolCallId });
      }
    }

    const metadata = ProjectChatMetadataReader.assistantMetadata(message);

    return {
      id: message.id,
      role: "assistant",
      text,
      reasoning,
      blocks,
      status: ProjectChatTranscriptMapper.statusFromUi(message.status),
      truncated: metadata?.truncated ?? false,
      runId: metadata?.runId ?? null,
      documentId: metadata?.documentId ?? context.documentId,
      chatId: metadata?.chatId ?? context.chatId,
      profileId: metadata?.profileId ?? context.profileId,
      modelId: metadata?.modelId ?? context.modelId,
      tools,
      error: metadata?.error ?? null,
      committedOperationIds: metadata?.committedOperationIds ?? [],
      usage: ProjectChatTranscriptMapper.usageFromUi(message),
      replay: metadata?.replay ?? null,
      createdAt: message.createdAt.toISOString(),
      updatedAt: ChatClock.nowIso(),
    };
  }

  static toPersistedUser(message: ThreadUserMessage): ChatUserMessage
  {
    const text = message.content.filter((part) => part.type === "text").map((part) => part.text).join("");

    return {
      id: message.id,
      role: "user",
      text,
      attachments: ProjectChatMetadataReader.userAttachments(message),
      createdAt: message.createdAt.toISOString(),
    };
  }

  private static userLike(message: ChatUserMessage): ThreadMessageLike
  {
    const content: ProjectChatThreadContentPart[] = [];

    if (message.text.length > 0) {
      content.push({ type: "text", text: message.text });
    }

    for (const attachment of message.attachments) {
      if (attachment.documentText) {
        content.push({ type: "file", filename: attachment.name, data: "", mimeType: attachment.mediaType });

        continue;
      }

      const image = attachment.thumbnailDataUrl ?? attachment.modelDataUrl;

      if (image !== null) {
        content.push({ type: "image", image, filename: attachment.name });
      }
    }

    return {
      id: message.id,
      role: "user",
      createdAt: new Date(message.createdAt),
      content,
      metadata: { custom: { [PROJECT_CHAT_METADATA_KEY]: { user: { attachments: message.attachments } } } },
    };
  }

  private static assistantLike(message: ChatAssistantMessage): ThreadMessageLike
  {
    const toolsById = new Map(message.tools.map((tool) => [tool.toolCallId, tool]));
    const blocks = message.blocks.length > 0 ? message.blocks : ChatAssistantTimeline.fromLegacy({ reasoning: message.reasoning, text: message.text, tools: message.tools });
    const content: ProjectChatThreadContentPart[] = [];

    for (const block of blocks) {
      if (block.type === "reasoning") {
        content.push({ type: "reasoning", text: block.text });

        continue;
      }

      if (block.type === "text") {
        // Replies saved by older builds still carry echoed turn records; strip them on read.
        content.push({ type: "text", text: AssistantTurnRecord.withoutEcho(block.text) });

        continue;
      }

      const activity = toolsById.get(block.toolCallId);

      if (activity !== undefined) {
        content.push(ProjectChatToolPartCodec.toPart(activity, true));
      }
    }

    const assistantMetadata: ProjectChatAssistantMetadata = {
      documentId: message.documentId,
      chatId: message.chatId,
      profileId: message.profileId,
      modelId: message.modelId,
      runId: message.runId,
      truncated: message.truncated,
      committedOperationIds: message.committedOperationIds,
      error: message.error,
      ...(message.replay === undefined || message.replay === null ? {} : { replay: message.replay }),
    };

    return {
      id: message.id,
      role: "assistant",
      createdAt: new Date(message.createdAt),
      content,
      status: ProjectChatTranscriptMapper.statusToUi(message.status),
      metadata: {
        custom: {
          [PROJECT_CHAT_METADATA_KEY]: { assistant: assistantMetadata },
          ...(message.usage === null || message.usage === undefined ? {} : { usage: message.usage }),
        },
      },
    };
  }

  private static usageFromUi(message: ThreadAssistantMessage): ChatTokenUsage | null
  {
    const raw = message.metadata?.custom?.["usage"];

    if (typeof raw !== "object" || raw === null) {
      return null;
    }

    const candidate = raw as Record<string, unknown>;
    const inputTokens = candidate["inputTokens"];
    const outputTokens = candidate["outputTokens"];

    if (
      typeof inputTokens !== "number"
      || !Number.isFinite(inputTokens)
      || inputTokens < 0
      || typeof outputTokens !== "number"
      || !Number.isFinite(outputTokens)
      || outputTokens < 0
    ) {
      return null;
    }

    return {
      inputTokens,
      outputTokens,
      totalTokens: inputTokens + outputTokens,
    };
  }

  private static statusToUi(status: ChatAssistantStatus): MessageStatus
  {
    if (status === "streaming") {
      return { type: "running" };
    }

    if (status === "complete") {
      return { type: "complete", reason: "stop" };
    }

    if (status === "error") {
      return { type: "incomplete", reason: "error" };
    }

    if (status === "cancelled") {
      return { type: "incomplete", reason: "cancelled" };
    }

    return { type: "incomplete", reason: "other" };
  }

  static statusFromUi(status: MessageStatus | undefined): ChatAssistantStatus
  {
    if (status === undefined || status.type === "running" || status.type === "requires-action") {
      return "streaming";
    }

    if (status.type === "complete") {
      return "complete";
    }

    if (status.reason === "cancelled") {
      return "cancelled";
    }

    if (status.reason === "error") {
      return "error";
    }

    return "interrupted";
  }
}
