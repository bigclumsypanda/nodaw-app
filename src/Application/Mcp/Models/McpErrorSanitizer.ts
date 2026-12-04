import { BEARER_PATTERN, MIN_KNOWN_SECRET_LENGTH, TOKEN_QUERY_PATTERN } from "../Config/McpConfig";

// Remote errors may echo headers or URLs; pass the resolved secret so its literal value is redacted wherever it appears.
export class McpErrorSanitizer
{
  static message(error: unknown, knownSecrets: readonly (string | null)[] = []): string
  {
    const raw = error instanceof Error ? error.message : String(error);

    const withKnownSecretsRedacted = knownSecrets.reduce<string>((message, secret) => {
      if (secret === null || secret.length < MIN_KNOWN_SECRET_LENGTH) {
        return message;
      }

      return message.split(secret).join("[redacted]");
    }, raw);

    return withKnownSecretsRedacted
      .replace(BEARER_PATTERN, "Bearer [redacted]")
      .replace(TOKEN_QUERY_PATTERN, "$1[redacted]")
      .slice(0, 500);
  }
}
