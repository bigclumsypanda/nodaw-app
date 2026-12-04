import type { TurnContextFocus } from "@/Application/Agents/Interfaces/TurnContextFocus";
import type { ChatScope } from "@/Application/Chat/Interfaces/ChatScope";
import type { ScopedChatStore } from "@/Application/Chat/Persistence/ScopedChatStore";
import type { WorkspaceFileSink } from "@/Application/Projects/Workspace/Interfaces/WorkspaceFileSink";
import type { ChatTurnRunner } from "@/Views/Models/Chat/Interfaces/ChatTurnRunner";

export interface ScopedChatRuntimeOptions
{
  readonly store: ScopedChatStore;
  readonly scope: ChatScope;
  readonly defaultTitlePrefix: string;
  readonly projectName: string;
  readonly runner: ChatTurnRunner;
  readonly focus?: () => TurnContextFocus | null;
  readonly files?: WorkspaceFileSink;
}
