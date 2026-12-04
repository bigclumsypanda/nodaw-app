import type { ChatToolImagePreview } from "@/Application/Chat/Interfaces/ChatToolImagePreview";
import type { ProviderErrorDiagnostic } from "@/Application/Security/Interfaces/ProviderErrorDiagnostic";

import type { AgentTurnReplay } from "../Interfaces/AgentTurnReplay";
import type { NoDawAgentEventBase } from "../Interfaces/NoDawAgentEventBase";
import type { NoDawGenerationOutcome } from "./NoDawGenerationOutcome";
import type { NoDawToolResultCategory } from "./NoDawToolResultCategory";

export type NoDawAgentEvent =
  | (NoDawAgentEventBase & {
    readonly type: "generation-started";
    readonly profileId: string;
    readonly modelId: string;
    readonly stepLimit: number;
  })
  | (NoDawAgentEventBase & {
    readonly type: "text-delta";
    readonly stepNumber: number;
    readonly delta: string;
  })
  | (NoDawAgentEventBase & {
    readonly type: "reasoning-delta";
    readonly stepNumber: number;
    readonly delta: string;
  })
  | (NoDawAgentEventBase & {
    readonly type: "tool-call-delta";
    readonly stepNumber: number;
    readonly toolName: string;
    readonly toolCallId: string;
    readonly input?: string;
  })
  | (NoDawAgentEventBase & {
    readonly type: "tool-requested";
    readonly stepNumber: number;
    readonly toolName: string;
    readonly toolCallId: string;
    readonly input?: string;
  })
  | (NoDawAgentEventBase & {
    readonly type: "tool-validation-failed";
    readonly stepNumber: number;
    readonly toolName: string;
    readonly toolCallId: string;
    readonly reason: string;
  })
  | (NoDawAgentEventBase & {
    readonly type: "tool-execution-started";
    readonly stepNumber: number;
    readonly toolName: string;
    readonly toolCallId: string;
  })
  | (NoDawAgentEventBase & {
    readonly type: "tool-result";
    readonly stepNumber: number;
    readonly toolName: string;
    readonly toolCallId: string;
    readonly category: NoDawToolResultCategory;
    readonly durationMs: number;
    readonly summary?: string;
    readonly output?: string;
    readonly message?: string;
    readonly preview?: ChatToolImagePreview;
  })
  | (NoDawAgentEventBase & {
    readonly type: "project-revision-changed";
    readonly toolName: string;
    readonly operationId: string;
    readonly previousRevision: number;
    readonly revision: number;
    readonly summary?: string;
    readonly affectedIds?: readonly string[];
  })
  | (NoDawAgentEventBase & {
    readonly type: "turn-replay";
    readonly replay: AgentTurnReplay;
  })
  | (NoDawAgentEventBase & {
    readonly type: "usage-updated";
    readonly inputTokens: number;
    readonly outputTokens: number;
  })
  | (NoDawAgentEventBase & {
    readonly type: "generation-completed";
    readonly outcome: NoDawGenerationOutcome;
    readonly finalText: string;
    readonly steps: number;
    readonly toolCalls: number;
    readonly message?: string;
    readonly truncated?: boolean;
    readonly inputTokens?: number;
    readonly outputTokens?: number;
  })
  | (NoDawAgentEventBase & {
    readonly type: "cancelled";
    readonly committedOperationIds: readonly string[];
  })
  | (NoDawAgentEventBase & {
    readonly type: "provider-error";
    readonly diagnostic: ProviderErrorDiagnostic;
  });
