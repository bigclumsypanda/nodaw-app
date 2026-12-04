export const REDACTED_LABEL = "[REDACTED]";

export const SENSITIVE_HEADER_NAMES: ReadonlySet<string> = new Set([
  "authorization",
  "proxy-authorization",
  "x-api-key",
  "api-key",
  "apikey",
  "x-auth-token",
  "x-access-token",
  "x-auth-apikey",
  "cookie",
  "set-cookie",
  "proxy-authenticate",
  "www-authenticate",
]);

export const CREDENTIAL_FIELD_NAME_PATTERN = /(?:^|[-_.])(?:api[-_]?key|auth(?:orization)?|access[-_]?token|bearer|credential|password|secret|token|session)(?:$|[-_.])/iu;

export const AUTHORIZATION_TOKEN_PATTERN = /\b(Bearer|Basic)\s+[^\s,;]+/giu;

// `authorization` is deliberately absent: masking that key would leave the Bearer token intact (see AUTHORIZATION_TOKEN_PATTERN).
export const INLINE_CREDENTIAL_PAIR_PATTERN = /["']?(?:api[-_]?key|token|secret|password)["']?\s*[=:]\s*["']?[^\s"',;]+/giu;
