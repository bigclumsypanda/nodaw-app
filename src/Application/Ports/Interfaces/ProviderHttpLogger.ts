import type { ProviderHttpLogEvent } from "@/Application/Ports/Interfaces/ProviderHttpLogEvent";

export interface ProviderHttpLogger
{
  // Metadata only: headers and bodies are deliberately left out.
  onResponse(event: ProviderHttpLogEvent): void;
}
