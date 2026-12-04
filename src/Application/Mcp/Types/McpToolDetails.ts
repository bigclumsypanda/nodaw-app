export interface McpToolDetails
{
  readonly mcp: {
    readonly serverId: string;
    readonly serverDisplayName: string;
    readonly toolName: string;
    readonly status: "completed";
    readonly summary: string;
    readonly truncated: boolean;
    readonly readOnly: boolean | null;
  };
}
