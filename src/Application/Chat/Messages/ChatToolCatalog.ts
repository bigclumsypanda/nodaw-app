import { AgentToolSetFactory } from "@/Application/Agents/Tools/AgentToolSetFactory";

import type { ChatToolKind } from "../Types/ChatToolKind";

export class ChatToolCatalog
{
  private static readonly kinds: ReadonlyMap<string, ChatToolKind> = new Map(AgentToolSetFactory.definitions().map((definition) => [definition.name, definition.kind]));

  static kindFor(toolName: string): ChatToolKind
  {
    return ChatToolCatalog.kinds.get(toolName) ?? "read";
  }
}
