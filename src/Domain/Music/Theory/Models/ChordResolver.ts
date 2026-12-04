import { THEORY_DATA } from "../../Theory/Config/TheoryData";
import { MidiPitch } from "../../Theory/Models/MidiPitch";
import type { ChordComposition, ResolvedChord } from "../../Theory/Types/TheoryTypes";

export class ChordResolver
{
  static isNoChord(symbol: string): boolean
  {
    const s = symbol.trim().toLowerCase();

    return s === "nc" || s === "n.c." || s === "-";
  }

  static resolveRoman(symbol: string, tonicPc: number): ResolvedChord | null
  {
    const { body, bassPc } = ChordResolver.splitSlash(symbol);

    if (body === null) {
      return null;
    }

    const match = /^(#{1,2}|b{1,2})?(VII|VI|IV|III|II|I|vii|vi|iv|iii|ii|i|V|v)/.exec(body);

    if (match === null) {
      return null;
    }

    const accidental = match[1] ?? "";
    const numeral = match[2] ?? "";
    const rest = body.slice(match[0].length);
    const base = THEORY_DATA.romanBase[numeral.toUpperCase()];

    if (base === undefined) {
      return null;
    }

    const majorDegree = [0, 2, 4, 5, 7, 9, 11][base - 1] ?? 0;
    let shift = 0;

    for (const ch of accidental) {
      shift += ch === "#" ? 1 : -1;
    }

    const rootPc = (((tonicPc + majorDegree + shift) % 12) + 12) % 12;
    const isMinor = numeral === numeral.toLowerCase();
    const intervals = ChordResolver.qualityIntervals(rest, isMinor ? "minor" : "major");

    if (intervals === null) {
      return null;
    }

    return { rootPc, intervals, bassPc };
  }

  static resolveSymbol(symbol: string): ResolvedChord | null
  {
    const { body, bassPc } = ChordResolver.splitSlash(symbol);

    if (body === null) {
      return null;
    }

    const match = /^([A-G])(#{1,2}|b{1,2})?(.*)$/.exec(body);

    if (match === null) {
      return null;
    }

    const rootName = `${match[1]}${match[2] ?? ""}`;
    const rootPc = MidiPitch.tonicPc(rootName);

    if (rootPc === null) {
      return null;
    }

    const intervals = ChordResolver.qualityIntervals(match[3] ?? "", "major");

    if (intervals === null) {
      return null;
    }

    return { rootPc, intervals, bassPc };
  }

  static compose(resolved: ResolvedChord, baseOctave = 3): ChordComposition
  {
    const rootMidi = resolved.rootPc + (baseOctave + 1) * 12;
    const tones = resolved.intervals.map((iv) => rootMidi + iv);

    return { rootMidi, tones };
  }

  private static splitSlash(symbol: string): { body: string | null; bassPc: number | null }
  {
    const slash = symbol.lastIndexOf("/");

    if (slash === -1) {
      return { body: symbol.trim(), bassPc: null };
    }

    const bassPc = MidiPitch.tonicPc(symbol.slice(slash + 1).trim());

    if (bassPc === null) {
      return { body: null, bassPc: null };
    }

    return { body: symbol.slice(0, slash).trim(), bassPc };
  }

  private static qualityIntervals(rest: string, base: "major" | "minor"): ReadonlyArray<number> | null
  {
    let triad: ReadonlyArray<number> = base === "minor" ? [0, 3, 7] : [0, 4, 7];
    let tail = rest;

    if (tail === "") {
      return triad;
    }

    if (tail === "m" || tail.toLowerCase() === "min") {
      return [0, 3, 7];
    }

    if (/^m7b5$/i.test(tail)) {
      return [0, 3, 6, 10];
    }

    if (/^(dim7|o7)$/i.test(tail)) {
      return [0, 3, 6, 9];
    }

    if (/^dim$/i.test(tail) || tail === "o") {
      return [0, 3, 6];
    }

    if (/^(aug|\+)/i.test(tail)) {
      const after = tail.replace(/^(aug|\+)/i, "");

      if (after === "" || after === "7") {
        return after === "" ? [0, 4, 8] : [0, 4, 8, 10];
      }

      return null;
    }

    const susMatch = /^(.*?)(sus2|sus4|sus)$/i.exec(tail);

    if (susMatch !== null) {
      const kind = (susMatch[2] ?? "").toLowerCase();
      triad = kind === "sus2" ? [0, 2, 7] : [0, 5, 7];
      tail = susMatch[1] ?? "";

      if (tail === "") {
        return triad;
      }
    } else if (/^5$/.test(tail)) {
      return [0, 7];
    }

    if (tail === "") {
      return triad;
    }

    const majMatch = /^(maj|M(?=\d))(.*)$/.exec(tail);

    if (majMatch !== null) {
      return ChordResolver.withUpperExtensions(triad, 11, majMatch[2] ?? "");
    }

    const minorMatch = /^m(.*)$/.exec(tail);

    if (minorMatch !== null && !/^aj/i.test(minorMatch[1] ?? "")) {
      triad = [0, 3, 7];

      return ChordResolver.withUpperExtensions(triad, 10, minorMatch[1] ?? "");
    }

    return ChordResolver.withUpperExtensions(triad, 10, tail);
  }

  private static withUpperExtensions(triad: ReadonlyArray<number>, seventh: 10 | 11, tail: string): ReadonlyArray<number> | null
  {
    if (tail === "") {
      return triad;
    }

    if (tail === "6") {
      return [...triad, 9];
    }

    const addMatch = /^add(9|11|13)$/.exec(tail);

    if (addMatch !== null) {
      const which = addMatch[1];
      let add = 21;

      if (which === "9") {
        add = 14;
      }

      if (which === "11") {
        add = 17;
      }

      return [...triad, add];
    }

    const extMatch = /^(7|9|11|13)((?:[#b](?:5|9|11|13))*)$/.exec(tail.replace(/[()]/g, ""));

    if (extMatch === null) {
      return null;
    }

    const ext = extMatch[1];
    const out = [...triad, seventh];

    if (ext !== "7") {
      out.push(14);
    }

    if (ext === "11" || ext === "13") {
      out.push(17);
    }

    if (ext === "13") {
      out.push(21);
    }

    return ChordResolver.altered(out, extMatch[2] ?? "");
  }

  private static altered(tones: readonly number[], alterations: string): ReadonlyArray<number>
  {
    const natural: Readonly<Record<string, number>> = { "5": 7, "9": 14, "11": 17, "13": 21 };
    let out = [...tones];

    for (const [, sign, degree] of alterations.matchAll(/([#b])(5|9|11|13)/g)) {
      const base = natural[degree ?? ""] ?? 0;

      out = [...out.filter((tone) => tone !== base), base + (sign === "#" ? 1 : -1)];
    }

    return out.sort((left, right) => left - right);
  }
}
