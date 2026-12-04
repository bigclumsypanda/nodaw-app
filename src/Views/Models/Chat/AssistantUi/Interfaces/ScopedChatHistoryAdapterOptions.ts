import type { ChatScope } from "@/Application/Chat/Interfaces/ChatScope";
import type { ScopedChatStore } from "@/Application/Chat/Persistence/ScopedChatStore";
import type { ProjectChatThreadRef } from "./ProjectChatThreadRef";

export interface ScopedChatHistoryAdapterOptions
{
  readonly store: ScopedChatStore;
  readonly scope: ChatScope;
  readonly threadRef: ProjectChatThreadRef;
}
