import type { McpServerContentBlock } from "../Types/McpServerContentBlock";

export interface McpServerCallResult
{
  readonly content: readonly McpServerContentBlock[];
  readonly isError: boolean;
}
