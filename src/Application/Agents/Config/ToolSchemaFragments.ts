export const STRING = { type: "string" };
export const OPTIONAL_BOOLEAN = { type: "boolean" };
export const PLUGIN_EXPRESSION_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["cc"],
  description: "The plugin sound's expression controller: cc 1-119 (default 11), fine: true for 14-bit (cc 1-31, fine part on cc+32).",
  properties: { cc: { type: "integer" }, fine: { type: "boolean" } },
};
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
