import type { AbcToken, ParsedAbc } from "../../Expansion/Types/ParsedAbc";

export class AbcParser
{
  static parse(body: string): ParsedAbc
  {
    const errors: Array<{ message: string; hint: string }> = [];
    const tokens: AbcToken[] = [];
    const parts = body.trim().split(/\s+/).filter((t) => t !== "");

    for (const part of parts) {
      if (part === "|") {
        continue;
      }

      const token = AbcParser.parseToken(part);

      if (token === null) {
        errors.push({ message: `Cannot parse ABC token \`${part}\`.`, hint: "The v0 subset is notes like `C`, `^F2`, `g/2` with `|` bars; anything richer belongs in `notes`." });
        continue;
      }

      tokens.push(token);
    }

    return { tokens, errors };
  }

  private static parseToken(part: string): AbcToken | null
  {
    const match = /^(\^{1,2}|_{1,2}|=)?([A-Ga-g])([,']*)([0-9/]*)([><]*)$/.exec(part);

    if (match === null) {
      return null;
    }

    if ((match[5] ?? "") !== "") {
      return null;
    }

    const accText = match[1] ?? "";
    let accidental: number | null = null;

    if (accText === "=") {
      accidental = 0;
    }

    if (accText.startsWith("^")) {
      accidental = accText.length;
    }

    if (accText.startsWith("_")) {
      accidental = -accText.length;
    }

    const letter = (match[2] ?? "").toUpperCase();
    let octave = (match[2] ?? "C") === (match[2] ?? "").toLowerCase() ? 1 : 0;

    for (const ch of match[3] ?? "") {
      octave += ch === "'" ? 1 : -1;
    }

    const lengthWhole = AbcParser.parseLength(match[4] ?? "");

    if (lengthWhole === null) {
      return null;
    }

    return { letter, accidental, octave, lengthWhole };
  }

  private static parseLength(raw: string): number | null
  {
    if (raw === "") {
      return 1 / 8;
    }

    const slash = raw.indexOf("/");

    if (slash === -1) {
      const num = Number(raw);

      if (!Number.isFinite(num) || num <= 0) {
        return null;
      }

      return (num / 8);
    }

    const head = raw.slice(0, slash);
    const tail = raw.slice(slash + 1);
    const num = head === "" ? 1 : Number(head);
    const den = tail === "" ? 2 : Number(tail);

    if (!Number.isFinite(num) || !Number.isFinite(den) || num <= 0 || den <= 0) {
      return null;
    }

    return num / den / 8;
  }

  static toMidi(token: AbcToken, tonicPc: number): number
  {
    const basePc: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
    const natural = basePc[token.letter] ?? 0;
    const shift = token.accidental ?? AbcParser.signatureShift(token.letter, tonicPc);
    const pc = (((natural + shift) % 12) + 12) % 12;

    return pc + (4 + 1) * 12 + token.octave * 12;
  }

  private static signatureShift(letter: string, tonicPc: number): number
  {
    const { sharps, flats } = AbcParser.signatureShape(AbcParser.fifthsOf(tonicPc));

    if (sharps.has(letter)) {
      return 1;
    }

    if (flats.has(letter)) {
      return -1;
    }

    return 0;
  }

  private static fifthsOf(tonicPc: number): number
  {
    const table: Record<number, number> = { 0: 0, 7: 1, 2: 2, 9: 3, 4: 4, 11: 5, 6: 6, 1: -5, 8: -4, 3: -3, 10: -2, 5: -1 };

    return table[tonicPc] ?? 0;
  }

  private static signatureShape(count: number): { sharps: Set<string>; flats: Set<string> }
  {
    const sharpOrder = ["F", "C", "G", "D", "A", "E", "B"];
    const flatOrder = ["B", "E", "A", "D", "G", "C", "F"];
    const sharps = new Set<string>();
    const flats = new Set<string>();

    for (let i = 0; i < Math.min(count, 7); i += 1) {
      sharps.add(sharpOrder[i] ?? "");
    }

    for (let i = 0; i < Math.min(-count, 7); i += 1) {
      flats.add(flatOrder[i] ?? "");
    }

    return { sharps, flats };
  }
}
