export class MusicToolPayload
{
  static parse(text: string | null | undefined): Record<string, unknown> | null
  {
    if (text === null || text === undefined || text.length === 0) {
      return null;
    }

    try {
      return MusicToolPayload.record(JSON.parse(text) as unknown);
    } catch {
      return null;
    }
  }

  static record(value: unknown): Record<string, unknown> | null
  {
    return typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : null;
  }

  static records(value: unknown): readonly Record<string, unknown>[]
  {
    return Array.isArray(value) ? value.map((entry) => MusicToolPayload.record(entry)).filter((entry): entry is Record<string, unknown> => entry !== null) : [];
  }

  static strings(value: unknown): readonly string[]
  {
    return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : [];
  }

  static text(value: unknown): string | null
  {
    return typeof value === "string" && value.length > 0 ? value : null;
  }

  static integer(value: unknown): number | null
  {
    return typeof value === "number" && Number.isFinite(value) ? Math.round(value) : null;
  }

  static join(items: readonly string[], max: number, separator = ", "): string
  {
    if (items.length <= max) {
      return items.join(separator);
    }

    return `${items.slice(0, max).join(separator)}, +${items.length - max} more`;
  }

  static count(value: number, noun: string): string
  {
    return `${value} ${noun}${value === 1 ? "" : "s"}`;
  }

  static number(value: number): string
  {
    return Number.isInteger(value) ? String(value) : String(Number(value.toFixed(3)));
  }

  static signed(value: number): string
  {
    const formatted = MusicToolPayload.number(value);

    return value > 0 ? `+${formatted}` : formatted;
  }
}
