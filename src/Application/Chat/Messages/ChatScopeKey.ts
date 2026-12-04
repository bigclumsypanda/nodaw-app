import type { ChatScope } from "../Interfaces/ChatScope";

export class ChatScopeKey
{
  static forScope(scope: ChatScope, chatId: string): string
  {
    return `project:${scope.projectId}/chat:${chatId}`;
  }

  static equals(left: ChatScope, right: ChatScope): boolean
  {
    return left.projectId === right.projectId;
  }

  static assertValid(scope: ChatScope): void
  {
    if (scope.projectId.trim().length === 0) {
      throw new Error("chat scope projectId must be non-empty");
    }
  }
}
