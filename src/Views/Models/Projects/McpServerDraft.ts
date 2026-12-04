import { MCP_DEFAULT_TIMEOUT_MS } from "@/Application/Mcp/Config/McpConfig";
import type { McpServerView } from "@/Application/Mcp/Interfaces/McpServerView";
import type { McpAuthMode } from "@/Application/Mcp/Types/McpAuthMode";
import type { McpTransportPolicy } from "@/Application/Mcp/Types/McpTransportPolicy";
import { McpToolList } from "./McpToolList";

export interface McpDraftState
{
  readonly id: string | null;
  readonly stableKey: string;
  readonly displayName: string;
  readonly url: string;
  readonly enabled: boolean;
  readonly transportPolicy: McpTransportPolicy;
  readonly authMode: McpAuthMode;
  readonly secretRef: string;
  readonly timeoutMs: string;
  readonly allowedTools: string;
  readonly deniedTools: string;
}

export const EMPTY_MCP_DRAFT: McpDraftState = {
  id: null,
  stableKey: "",
  displayName: "",
  url: "",
  enabled: true,
  transportPolicy: "streamable-http",
  authMode: "none",
  secretRef: "",
  timeoutMs: String(MCP_DEFAULT_TIMEOUT_MS),
  allowedTools: "",
  deniedTools: "",
};

export function toMcpDraft(view: McpServerView): McpDraftState
{
  return {
    id: view.id,
    stableKey: view.stableKey,
    displayName: view.displayName,
    url: view.url,
    enabled: view.enabled,
    transportPolicy: view.transportPolicy,
    authMode: view.authMode,
    secretRef: view.secretRef ?? "",
    timeoutMs: String(view.timeoutMs),
    allowedTools: McpToolList.format(view.allowedTools),
    deniedTools: McpToolList.format(view.deniedTools),
  };
}
