import type { NoDawToolResultCategory } from "../Types/NoDawToolResultCategory";

export interface NoDawRecordedToolCall
{
  readonly toolName: string;
  readonly toolCallId: string;
  readonly category: NoDawToolResultCategory;
  readonly operationId?: string;
  readonly durationMs: number;
}
