import type { NoDawToolOutcome } from "../Types/NoDawToolOutcome";
import type { NoDawBoundTool } from "./NoDawBoundTool";
import type { NoDawRecordedToolCall } from "./NoDawRecordedToolCall";

export interface NoDawToolExecutor
{
  readonly definitions: readonly NoDawBoundTool[];
  execute(name: string, input: unknown, toolCallId: string, signal?: AbortSignal): Promise<NoDawToolOutcome>;
  records(): readonly NoDawRecordedToolCall[];
}
