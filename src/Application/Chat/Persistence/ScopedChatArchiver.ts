import type { ChatRepository } from "@/Application/Persistence/Interfaces/ChatRepository";

import type { ArchiveChatInput } from "../Interfaces/ArchiveChatInput";
import type { ArchivedChatScope } from "../Interfaces/ScopedChatSession";
import { ChatClock } from "./ChatClock";
import { ScopedChatSessionCodec } from "./ScopedChatSessionCodec";

export class ScopedChatArchiver
{
  static async archiveChat(chat: ChatRepository, input: ArchiveChatInput): Promise<boolean>
  {
    const record = await chat.getSession(input.chatId);

    if (record === null) {
      return false;
    }

    const session = ScopedChatSessionCodec.decode(record);

    if (session === null || session.archivedScope !== null) {
      return false;
    }

    await ScopedChatArchiver.writeArchivedScope(chat, record.id, input.projectName);

    return true;
  }

  static async unarchiveChat(chat: ChatRepository, chatId: string): Promise<boolean>
  {
    const record = await chat.getSession(chatId);

    if (record === null) {
      return false;
    }

    const session = ScopedChatSessionCodec.decode(record);

    if (session === null || session.archivedScope === null) {
      return false;
    }

    await chat.setArchivedScope(record.id, null, ChatClock.nowIso());

    return true;
  }

  private static async writeArchivedScope(chat: ChatRepository, chatId: string, projectName: string): Promise<void>
  {
    const archived: ArchivedChatScope = { projectName, archivedAt: ChatClock.nowIso() };

    await chat.setArchivedScope(chatId, ScopedChatSessionCodec.encodeArchived(archived), archived.archivedAt);
  }
}
