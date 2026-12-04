import type { NoDawToolOutcome } from "../Types/NoDawToolOutcome";

export class ToolInputIgnoredKeys
{
  private static readonly SHOWN = 8;

  static find(input: unknown, schema: Readonly<Record<string, unknown>>): string[]
  {
    const found: string[] = [];
    const properties = ToolInputIgnoredKeys.properties(schema);

    if (typeof input !== "object" || input === null || properties === null) {
      return found;
    }

    for (const [key, value] of Object.entries(input)) {
      ToolInputIgnoredKeys.walk(value, properties[key], key, found);
    }

    return found;
  }

  static note(outcome: NoDawToolOutcome, ignored: readonly string[]): NoDawToolOutcome
  {
    if (!outcome.ok || ignored.length === 0) {
      return outcome;
    }

    const more = ignored.length > ToolInputIgnoredKeys.SHOWN ? ` and ${ignored.length - ToolInputIgnoredKeys.SHOWN} more` : "";
    const note = `Ignored, this tool does not take them: ${ignored.slice(0, ToolInputIgnoredKeys.SHOWN).join(", ")}${more}; see its input schema.`;

    return { ...outcome, summary: outcome.summary === undefined ? note : `${outcome.summary} ${note}` };
  }

  private static walk(value: unknown, schema: unknown, path: string, found: string[]): void
  {
    if (typeof schema !== "object" || schema === null || typeof value !== "object" || value === null) {
      return;
    }

    const record = schema as Record<string, unknown>;

    if (Array.isArray(value)) {
      value.forEach((item, index) => ToolInputIgnoredKeys.walk(item, record["items"], `${path}[${index}]`, found));

      return;
    }

    const properties = ToolInputIgnoredKeys.properties(record);

    if (properties === null) {
      return;
    }

    for (const [key, entry] of Object.entries(value)) {
      if (!Object.hasOwn(properties, key)) {
        if (record["additionalProperties"] === false) {
          found.push(`${path}.${key}`);
        }

        continue;
      }

      ToolInputIgnoredKeys.walk(entry, properties[key], `${path}.${key}`, found);
    }
  }

  private static properties(schema: Readonly<Record<string, unknown>>): Readonly<Record<string, unknown>> | null
  {
    const properties = schema["properties"];

    return typeof properties === "object" && properties !== null ? properties as Record<string, unknown> : null;
  }
}
