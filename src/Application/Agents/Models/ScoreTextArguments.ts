export class ScoreTextArguments
{
  private static readonly ENTRY = /^([A-Za-z0-9_][A-Za-z0-9_-]*)(?:\/([A-Za-z0-9_][A-Za-z0-9_-]*))?:(\d+)$/u;
  private static readonly CHORDS = /^([A-Za-z0-9_][A-Za-z0-9_-]*)(?:\/([A-Za-z0-9_][A-Za-z0-9_-]*))?:\s*(.+)$/u;
  private static readonly NUMBERS: Readonly<Record<string, string>> = { tempo: "tempo", swing: "swing", seed: "seed", gen: "gen", "feel.amount": "feelAmount" };

  static read(value: unknown, schema: unknown): unknown
  {
    const kind = typeof schema === "object" && schema !== null ? (schema as Record<string, unknown>)["x-score-text"] : undefined;

    switch (kind) {
      case "form":
        return ScoreTextArguments.lines(value, "form", (text) => ScoreTextArguments.form(text)) ?? value;
      case "chords":
        return ScoreTextArguments.lines(value, "chords", (text) => ScoreTextArguments.chords(text)) ?? value;
      case "header":
        return typeof value === "string" ? (ScoreTextArguments.header(value) ?? value) : value;
      case "sections":
        return Array.isArray(value) ? value.map((entry) => ScoreTextArguments.overrides(entry)) : (ScoreTextArguments.lines(value, "section", (text) => ScoreTextArguments.override(text)) ?? value);
      default:
        return value;
    }
  }

  private static lines(value: unknown, keyword: string, one: (text: string) => readonly Record<string, unknown>[] | null): Record<string, unknown>[] | null
  {
    const parts = typeof value === "string" ? value.split(/[\n;]/u) : ScoreTextArguments.strings(value);

    if (parts === null) {
      return null;
    }

    const read: Record<string, unknown>[] = [];

    for (const part of parts.map((line) => line.trim().replace(new RegExp(`^${keyword}\\s+`, "u"), "")).filter((line) => line !== "")) {
      const entries = one(part);

      if (entries === null) {
        return null;
      }

      read.push(...entries);
    }

    return read.length === 0 ? null : read;
  }

  private static form(text: string): Record<string, unknown>[] | null
  {
    const entries: Record<string, unknown>[] = [];

    for (const token of text.split(/\s+/u)) {
      const match = ScoreTextArguments.ENTRY.exec(token);

      if (match === null) {
        return null;
      }

      entries.push({ section: match[1], ...(match[2] === undefined ? {} : { variant: match[2] }), bars: Number(match[3]) });
    }

    return entries;
  }

  private static chords(text: string): Record<string, unknown>[] | null
  {
    const match = ScoreTextArguments.CHORDS.exec(text);

    if (match === null) {
      return null;
    }

    const symbols = (match[3] ?? "").split("|").map((symbol) => symbol.trim()).filter((symbol) => symbol !== "");

    return [{ section: match[1], ...(match[2] === undefined ? {} : { variant: match[2] }), symbols }];
  }

  private static header(text: string): Record<string, unknown> | null
  {
    const header: Record<string, unknown> = {};

    for (const token of text.trim().replace(/^song\s+/u, "").split(/\s+/u).filter((part) => part !== "")) {
      const [key = "", value = ""] = token.split("=");
      const known = ScoreTextArguments.field(key, value);

      if (value === "" || known === null) {
        return null;
      }

      Object.assign(header, known);
    }

    return Object.keys(header).length === 0 ? null : header;
  }

  private static override(text: string): Record<string, unknown>[] | null
  {
    const [section = "", ...rest] = text.split(/\s+/u);
    const fields = ScoreTextArguments.header(rest.join(" "));

    return section === "" || fields === null ? null : [{ section, ...fields }];
  }

  private static overrides(entry: unknown): unknown
  {
    if (typeof entry === "string") {
      return ScoreTextArguments.override(entry.trim().replace(/^section\s+/u, ""))?.[0] ?? entry;
    }

    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) {
      return entry;
    }

    const { meter, key, ...rest } = entry as Record<string, unknown>;
    const read = { ...(typeof meter === "string" ? ScoreTextArguments.field("meter", meter) : null), ...(typeof key === "string" ? ScoreTextArguments.field("key", key) : null) };

    return { ...rest, ...(meter !== undefined && typeof meter !== "string" ? { meter } : {}), ...(key !== undefined && typeof key !== "string" ? { key } : {}), ...read };
  }

  private static field(key: string, value: string): Record<string, unknown> | null
  {
    const number = ScoreTextArguments.NUMBERS[key];

    if (number !== undefined) {
      return Number.isFinite(Number(value)) ? { [number]: Number(value) } : null;
    }

    if (key === "key") {
      const [tonic = "", mode] = value.split(":");

      return { keyTonic: tonic, ...(mode === undefined ? {} : { keyMode: mode }) };
    }

    if (key === "meter") {
      const [num, den] = value.split("/").map(Number);

      return Number.isInteger(num) && Number.isInteger(den) ? { meterNum: num, meterDen: den } : null;
    }

    return key === "feel" ? { feel: value } : null;
  }

  private static strings(value: unknown): string[] | null
  {
    return Array.isArray(value) && value.length > 0 && value.every((entry) => typeof entry === "string") ? value : null;
  }
}
