export const STRING = { type: "string" };
export const OPTIONAL_BOOLEAN = { type: "boolean" };
export const CREDENTIAL_LIKE_KEYS: ReadonlySet<string> = new Set([
  "apikey",
  "api-key",
  "api_key",
  "baseurl",
  "base-url",
  "base_url",
  "credential",
  "credentials",
  "secret",
  "secrets",
  "token",
  "tokens",
  "password",
  "authorization",
]);
