import type { ProviderFetch } from "@/Application/Ports/Types/ProviderFetch";

export interface McpHttpPort
{
  createMcpFetch(): ProviderFetch;
}
