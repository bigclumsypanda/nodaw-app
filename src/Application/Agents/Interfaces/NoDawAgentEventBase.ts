import type { NoDawAgentMode } from "../Types/NoDawAgentMode";

export interface NoDawAgentEventBase
{
  readonly agentId: string;
  readonly mode: NoDawAgentMode;
  readonly contextKey: string;
  readonly turnId: string;
}
