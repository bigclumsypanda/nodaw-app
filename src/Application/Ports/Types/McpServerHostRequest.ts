// Mirrors mcp_server::bridge::BridgeRequest; `arguments` is untrusted client input; cancelCall expects no reply.
export type McpServerHostRequest = { readonly kind: "listTools"; readonly requestId: string } | {
  readonly kind: "callTool";
  readonly requestId: string;
  readonly name: string;
  readonly arguments: unknown;
  readonly clientName?: string;
  readonly remote?: boolean;
} | { readonly kind: "cancelCall"; readonly requestId: string };
