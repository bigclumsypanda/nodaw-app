import type { NoDawRecordedToolCall } from "./NoDawRecordedToolCall";

export interface NoDawAgentStepRecord
{
  readonly stepNumber: number;
  readonly text: string;
  readonly reasoningText?: string;
  readonly toolCalls: readonly NoDawRecordedToolCall[];
  readonly inputTokens?: number;
  readonly outputTokens?: number;
}
