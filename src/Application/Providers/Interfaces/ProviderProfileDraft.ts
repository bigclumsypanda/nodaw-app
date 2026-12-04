import type { ProviderKind } from "@/Application/Ports/Types/ProviderKind";

// Transient form input: the credential is never placed on a persisted profile.
export interface ProviderProfileDraft
{
  readonly id?: string;
  readonly name: string;
  readonly kind: ProviderKind;
  readonly baseUrl: string;
  readonly credential?: string;
  readonly removeCredential?: boolean;
  readonly allowCredentialRetarget?: boolean;
  readonly isDefault?: boolean;
}
