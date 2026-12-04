import type { ProviderKind } from "@/Application/Ports/Types/ProviderKind";

// Secrets never travel through this draft: API keys go through `PiAuthPort.login`.
export interface PiProviderDraft
{
  readonly id: string | null;
  readonly name: string;
  readonly kind: ProviderKind;
  readonly baseUrl: string;
}
