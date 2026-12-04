import type { McpContentBlock } from "./McpContentBlock";

export interface McpCallResult
{
  readonly isError: boolean;
  readonly content: readonly McpContentBlock[];
  readonly structuredContent: Readonly<Record<string, unknown>> | null;
}
