export interface ProviderTrustRules
{
  // Explicit configuration only, never document-controlled.
  readonly allowCustomEndpoint?: boolean;
  readonly acceptInvalidCertificates?: false;
}
