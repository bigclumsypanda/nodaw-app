import { PICK_PATTERNS } from "@/Domain/Music/Expansion/Config/IdiomData";

export class ClipStylePattern
{
  private static readonly STRIKE = /(^|[\s[<|])([A-Za-z0-9#',+]+)/gu;

  static convert(pattern: string | null, style: string | null, pick: string): string | null
  {
    if (style === "pick") {
      return ClipStylePattern.pickPattern(pick);
    }

    if (pattern === null) {
      return null;
    }

    if (style === "strum") {
      return pattern.split("|").map((bar) => ClipStylePattern.strokes(bar)).join("|");
    }

    if (style === null || style === "piano") {
      return pattern.replace(ClipStylePattern.STRIKE, (_, lead: string) => `${lead}1`);
    }

    return null;
  }

  static pickPattern(name: string): string
  {
    return Object.hasOwn(PICK_PATTERNS, name) ? PICK_PATTERNS[name as keyof typeof PICK_PATTERNS] : PICK_PATTERNS.travis;
  }

  static pickPreset(pattern: string | null): string | null
  {
    if (pattern === null) {
      return null;
    }

    return Object.entries(PICK_PATTERNS).find(([, text]) => text === pattern.trim())?.[0] ?? null;
  }

  private static strokes(bar: string): string
  {
    let step = -1;

    return bar.replace(/\S+/gu, (token) => {
      step += 1;

      if (token === "." || token === "-") {
        return token;
      }

      let inner = 0;

      return token.replace(ClipStylePattern.STRIKE, (_, lead: string) => {
        const stroke = (token.startsWith("[") ? inner : step) % 2 === 0 ? "d" : "u";

        inner += 1;

        return `${lead}${stroke}`;
      });
    });
  }
}
