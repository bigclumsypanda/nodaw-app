import type { NoDawAgentEventBase } from "@/Application/Agents/Interfaces/NoDawAgentEventBase";
import type { NoDawAgentEvent } from "@/Application/Agents/Types/NoDawAgentEvent";

export interface PiTurnEventHandlerDependencies
{
  readonly base: NoDawAgentEventBase;
  readonly stepLimit: number;
  readonly profileId: string;
  readonly modelId: string;
  readonly emit: (event: NoDawAgentEvent) => void;
}
