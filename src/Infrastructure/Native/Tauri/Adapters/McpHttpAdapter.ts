import { fetch as tauriFetch } from "@tauri-apps/plugin-http";

import type { McpHttpPort } from "@/Application/Ports/Interfaces/McpHttpPort";
import type { ProviderFetch } from "@/Application/Ports/Types/ProviderFetch";

// MCP servers check `Origin` and rarely send CORS; an empty `Origin` makes the plugin (`unsafe-headers`) drop it.
export class McpHttpAdapter
{
  static create(): McpHttpPort
  {
    return {
      createMcpFetch(): ProviderFetch
      {
        return (input, init) => {
          const headers = new Headers(init?.headers);

          headers.set("Origin", "");

          return tauriFetch(input, { ...init, headers });
        };
      },
    };
  }
}
