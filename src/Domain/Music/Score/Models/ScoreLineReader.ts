import type { ScoreDiagnostic, SectionAddress } from "../../Score/Types/ScoreAst";

export class ScoreLineReader
{
  static hasForbiddenTextChars(text: string): boolean
  {
    for (const character of text) {
      const code = character.codePointAt(0) ?? 0;

      if (code < 0x20 || code === 0x7f || character === '"') {
        return true;
      }
    }

    return false;
  }

  static fail(line: number, column: number, code: ScoreDiagnostic["code"], message: string, hint: string): ScoreDiagnostic
  {
    return { line, column, code, message, hint };
  }

  static stripComment(raw: string): string
  {
    let inQuote = false;

    for (let i = 0; i < raw.length; i += 1) {
      const ch = raw[i];

      if (ch === '"') {
        inQuote = !inQuote;
      }

      // `#` starts a comment only outside quotes at a word boundary, so occurrence addresses like `A#2` survive.
      if (ch === "#" && !inQuote && (i === 0 || raw[i - 1] === " " || raw[i - 1] === "\t")) {
        return raw.slice(0, i);
      }
    }

    return raw;
  }

  static headWord(stripped: string): string
  {
    const space = stripped.search(/\s/);

    if (space === -1) {
      return stripped;
    }

    return stripped.slice(0, space);
  }

  static tokenize(stripped: string): string[]
  {
    return ScoreLineReader.tokenizeQuoted(stripped).map((token) => token.text).filter((text) => text !== "");
  }

  static tokenizeQuoted(stripped: string): Array<{ text: string; quoted: boolean }>
  {
    const tokens: Array<{ text: string; quoted: boolean }> = [];
    let current = "";
    let quoted = false;
    let inQuote = false;

    for (let i = 0; i < stripped.length; i += 1) {
      const ch = stripped[i] ?? "";

      if (ch === '"') {
        quoted ||= current === "";
        inQuote = !inQuote;
        continue;
      }

      if (!inQuote && (ch === " " || ch === "\t")) {
        if (current !== "" || quoted) {
          tokens.push({ text: current, quoted });
          current = "";
          quoted = false;
        }

        continue;
      }

      current += ch;
    }

    if (current !== "" || quoted) {
      tokens.push({ text: current, quoted });
    }

    return tokens;
  }

  static parseValue(raw: string): string | number | boolean
  {
    if (raw === "true") {
      return true;
    }

    if (raw === "false") {
      return false;
    }

    const num = Number(raw);

    if (raw !== "" && Number.isFinite(num)) {
      return num;
    }

    return raw;
  }

  static parseSectionAddress(addr: string): SectionAddress | null
  {
    const hash = addr.indexOf("#");
    const slash = addr.indexOf("/");
    let section = addr;
    let occurrence: number | null = null;
    let variant: string | null = null;

    if (hash !== -1) {
      section = addr.slice(0, hash);
      const rest = addr.slice(hash + 1);
      const vSlash = rest.indexOf("/");

      if (vSlash === -1) {
        occurrence = Number(rest) || null;
      } else {
        occurrence = Number(rest.slice(0, vSlash)) || null;
        variant = rest.slice(vSlash + 1) || null;
      }
    } else if (slash !== -1) {
      section = addr.slice(0, slash);
      variant = addr.slice(slash + 1) || null;
    }

    if (section === "" || section.includes(",") || section.includes(" ")) {
      return null;
    }

    return { section, occurrence, variant };
  }
}
