import type { McpToolIssue } from "./McpToolIssue";

export interface McpConnectionTestResult
{
  readonly ok: boolean;
  readonly serverName: string | null;
  readonly serverVersion: string | null;
  readonly protocolVersion: string | null;
  readonly toolCount: number;
  readonly registeredToolCount: number;
  readonly issues: readonly McpToolIssue[];
  readonly message: string | null;
}
