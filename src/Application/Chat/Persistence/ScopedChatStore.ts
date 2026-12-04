import type { ChatRepository } from "@/Application/Persistence/Interfaces/ChatRepository";
import type { AppendUserTurnOptions } from "../Interfaces/AppendUserTurnOptions";
import type { ChatAssistantMessage } from "../Interfaces/ChatAssistantMessage";
import type { ChatScope } from "../Interfaces/ChatScope";
import type { ChatSelectionUpdate } from "../Interfaces/ChatSelectionUpdate";
import type { ChatStoreEvents } from "../Interfaces/ChatStoreEvents";
import type { ChatToolActivity } from "../Interfaces/ChatToolActivity";
import type { ChatUserMessage } from "../Interfaces/ChatUserMessage";
import type { CreateChatOptions } from "../Interfaces/CreateChatOptions";
import type { ScopedChatSession } from "../Interfaces/ScopedChatSession";
import { ChatTextBounder } from "../Messages/ChatTextBounder";
import { ChatUserMessageFactory } from "../Messages/ChatUserMessageFactory";
import type { ChatMessage } from "../Types/ChatMessage";
import { ChatAssistantEnvelopeCodec } from "./ChatAssistantEnvelopeCodec";
import { ChatClock } from "./ChatClock";
import { ChatToolRowCodec } from "./ChatToolRowCodec";
import { ChatTranscriptReader } from "./ChatTranscriptReader";
import { ScopedChatSessionRegistry } from "./ScopedChatSessionRegistry";

export class ScopedChatStore
{
  private readonly chat: ChatRepository;
  private readonly events: ChatStoreEvents;
  private readonly sessions: ScopedChatSessionRegistry;
  private readonly transcript: ChatTranscriptReader;
  private readonly messagesByChat = new Map<string, ChatMessage[]>();

  constructor(chat: ChatRepository, events: ChatStoreEvents = {})
  {
    this.chat = chat;
    this.events = events;
    this.sessions = new ScopedChatSessionRegistry(chat, events);
    this.transcript = new ChatTranscriptReader(chat);
  }

  async listSessions(scope: ChatScope): Promise<readonly ScopedChatSession[]>
  {
    return this.sessions.listSessions(scope);
  }

  async listArchived(projectId: string): Promise<readonly ScopedChatSession[]>
  {
    return this.sessions.listArchived(projectId);
  }

  async getSession(scope: ChatScope, chatId: string): Promise<ScopedChatSession | null>
  {
    return this.sessions.getSession(scope, chatId);
  }

  async createChat(scope: ChatScope, options: CreateChatOptions = {}): Promise<ScopedChatSession>
  {
    const session = await this.sessions.createChat(scope, options);
    this.messagesByChat.set(session.id, []);

    return session;
  }

  async renameChat(scope: ChatScope, chatId: string, title: string): Promise<ScopedChatSession | null>
  {
    return this.sessions.renameChat(scope, chatId, title);
  }

  async setChatModel(scope: ChatScope, chatId: string, profileId: string | null, modelId: string | null): Promise<ScopedChatSession | null>
  {
    return this.sessions.setChatModel(scope, chatId, profileId, modelId);
  }

  async setChatSelection(scope: ChatScope, chatId: string, update: ChatSelectionUpdate): Promise<ScopedChatSession | null>
  {
    return this.sessions.setChatSelection(scope, chatId, update);
  }

  async setChatReasoningEffort(scope: ChatScope, chatId: string, reasoningEffort: ScopedChatSession["reasoningEffort"]): Promise<ScopedChatSession | null>
  {
    return this.sessions.setChatReasoningEffort(scope, chatId, reasoningEffort);
  }

  async deleteChat(scope: ChatScope, chatId: string): Promise<boolean>
  {
    const deleted = await this.sessions.deleteChat(scope, chatId);

    if (deleted) {
      this.messagesByChat.delete(chatId);
    }

    return deleted;
  }

  async archiveChat(scope: ChatScope, chatId: string, projectName: string): Promise<boolean>
  {
    return this.sessions.archiveChat(scope, chatId, projectName);
  }

  async unarchiveChat(scope: ChatScope, chatId: string): Promise<boolean>
  {
    return this.sessions.unarchiveChat(scope, chatId);
  }

  async listMessages(chatId: string): Promise<readonly ChatMessage[]>
  {
    const cached = this.messagesByChat.get(chatId);

    if (cached !== undefined) {
      return [...cached];
    }

    const records = await this.chat.listMessages(chatId);
    const messages = [...(await this.transcript.read(records))];
    this.messagesByChat.set(chatId, messages);

    return [...messages];
  }

  async appendUserTurn(session: ScopedChatSession, text: string, options: AppendUserTurnOptions = {}): Promise<ChatUserMessage>
  {
    const safeText = ChatTextBounder.clampText(text).trim();

    if (safeText.length === 0) {
      throw new Error("message text must be non-empty");
    }

    const message = ChatUserMessageFactory.create(safeText, options);

    return this.appendUserMessage(session, message);
  }

  async appendUserMessage(session: ScopedChatSession, message: ChatUserMessage): Promise<ChatUserMessage>
  {
    const existing = await this.listMessages(session.id);
    const isFirstUserMessage = !existing.some((entry) => entry.role === "user");

    await this.chat.commitMessage(session.id, {
      id: message.id,
      role: "user",
      content: JSON.stringify({ v: 1, text: message.text, attachments: message.attachments }),
      createdAt: message.createdAt,
    }, message.createdAt);

    this.messagesByChat.set(session.id, [...existing, message]);

    if (isFirstUserMessage) {
      await this.sessions.applyDefaultTitle(session, message.text, message.createdAt);
    } else {
      await this.sessions.recordActivity(session.scope, session.id, message.createdAt);
    }

    this.events.onMessagesChanged?.(session.id);

    return message;
  }

  async appendAssistantMessage(session: ScopedChatSession, message: ChatAssistantMessage): Promise<ChatAssistantMessage>
  {
    // Keyed by the owning session, never the live run, so a turn resolving before the thread is known lands right.
    const normalized: ChatAssistantMessage = { ...message, chatId: session.id, documentId: ScopedChatStore.anchorId(session) };
    await this.persistAssistant(normalized, normalized.tools, true);
    this.messagesByChat.set(session.id, [...(this.messagesByChat.get(session.id) ?? []), normalized]);
    await this.sessions.recordActivity(session.scope, session.id, normalized.updatedAt);
    this.events.onMessagesChanged?.(session.id);

    return normalized;
  }

  async beginAssistantTurn(input: {
    readonly session: ScopedChatSession;
    readonly runId: string;
    readonly profileId: string | null;
    readonly modelId: string | null;
  }): Promise<ChatAssistantMessage>
  {
    const timestamp = ChatClock.nowIso();

    const message: ChatAssistantMessage = {
      id: crypto.randomUUID(),
      role: "assistant",
      text: "",
      reasoning: "",
      blocks: [],
      truncated: false,
      status: "streaming",
      runId: input.runId,
      documentId: ScopedChatStore.anchorId(input.session),
      chatId: input.session.id,
      profileId: input.profileId,
      modelId: input.modelId,
      tools: [],
      error: null,
      committedOperationIds: [],
      usage: null,
      createdAt: timestamp,
      updatedAt: timestamp,
    };

    await this.persistAssistant(message, [], true);
    this.messagesByChat.set(input.session.id, [...(this.messagesByChat.get(input.session.id) ?? []), message]);
    this.events.onMessagesChanged?.(input.session.id);

    return message;
  }

  async updateAssistantTurn(message: ChatAssistantMessage): Promise<ChatAssistantMessage>
  {
    const next: ChatAssistantMessage = { ...message, updatedAt: ChatClock.nowIso() };
    await this.persistAssistant(next, next.tools, false);
    this.messagesByChat.set(next.chatId, (this.messagesByChat.get(next.chatId) ?? []).map((entry) => entry.id === next.id ? next : entry));
    this.events.onMessagesChanged?.(next.chatId);

    return next;
  }

  clearCache(): void
  {
    this.sessions.clearCachedSessions();
    this.messagesByChat.clear();
  }

  private static anchorId(session: ScopedChatSession): string
  {
    return session.scope.projectId;
  }

  private async persistAssistant(message: ChatAssistantMessage, tools: readonly ChatToolActivity[], firstWrite: boolean): Promise<void>
  {
    const withTools: ChatAssistantMessage = { ...message, tools: [...tools] };

    if (firstWrite) {
      await this.chat.commitMessage(withTools.chatId, {
        id: withTools.id,
        role: "assistant",
        content: ChatAssistantEnvelopeCodec.encode(withTools),
        createdAt: withTools.createdAt,
        toolEvents: ChatToolRowCodec.toEventInputs(withTools),
      }, withTools.updatedAt);

      return;
    }

    await this.chat.updateMessage(withTools.id, ChatAssistantEnvelopeCodec.encode(withTools), ChatToolRowCodec.toEventInputs(withTools), withTools.updatedAt);
  }
}
