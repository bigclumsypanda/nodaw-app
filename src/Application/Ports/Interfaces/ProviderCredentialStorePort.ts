// Plaintext exists only during one call: never in Zustand, localStorage, query caches, SQLite, diagnostics or errors.

import type { ProviderCredentialRecord } from "@/Application/Ports/Types/ProviderCredentialRecord";
import type { ProviderCredentialRecordWrite } from "@/Application/Ports/Types/ProviderCredentialRecordWrite";
import type { ProviderCredentialWriteOutcome } from "@/Application/Ports/Types/ProviderCredentialWriteOutcome";

export interface ProviderCredentialStorePort
{
  getProviderCredential(profileId: string): Promise<string | null>;
  // Never returns the secret, so plaintext stays out of webview memory on routine renders.
  hasProviderCredential(profileId: string): Promise<boolean>;
  setProviderCredential(profileId: string, value: string): Promise<void>;
  deleteProviderCredential(profileId: string): Promise<void>;
  readProviderCredentialRecord(profileId: string): Promise<ProviderCredentialRecord>;
  writeProviderCredentialRecord(input: ProviderCredentialRecordWrite): Promise<ProviderCredentialWriteOutcome>;
}
