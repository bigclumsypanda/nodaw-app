import type { NoDawAgentEvent } from "../Types/NoDawAgentEvent";
import type { NoDawRecordedToolCall } from "./NoDawRecordedToolCall";

export interface AgentToolExecutionHooks
{
  readonly contextKey: string;
  readonly signal?: AbortSignal;
  readonly isCurrent: () => boolean;
  readonly remote?: boolean;
  readonly getStepNumber: () => number;
  readonly now?: () => number;
  readonly scoreRevision?: () => string | null;
  readonly emit: (event: NoDawAgentEvent) => void;
  readonly createBase: () => Pick<NoDawAgentEvent, "agentId" | "mode" | "contextKey" | "turnId"> & {
    readonly agentId: string;
    readonly mode: NoDawAgentEvent["mode"];
    readonly contextKey: string;
    readonly turnId: string;
  };
  readonly onMutationCommitted?: (operationId: string) => void;
  readonly onToolRecorded?: (record: NoDawRecordedToolCall & { readonly stepNumber: number }) => void;
  readonly onRevisionChanged?: (change: {
    readonly toolName: string;
    readonly operationId: string;
    readonly previousRevision: number;
    readonly revision: number;
    readonly summary?: string;
    readonly affectedIds?: readonly string[];
  }) => void;
}
