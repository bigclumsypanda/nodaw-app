import type { NoDawBoundTool } from "@/Application/Agents/Interfaces/NoDawBoundTool";

export interface McpServerToolSet
{
  readonly tools: readonly NoDawBoundTool[];
  readonly contextKey: string;
  readonly isCurrent: () => boolean;
  readonly scoreRevision?: () => string | null;
}
