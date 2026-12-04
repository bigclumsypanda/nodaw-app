import { describe, expect, it } from "vitest";

import { ChordResolver } from "@/Domain/Music/Theory/Models/ChordResolver";

describe("ChordResolver", () => {
  it.each([
    { symbol: "Dm", tonic: "C", tones: [50, 53, 57], fourth: 62, note: "Dm (ii) in C major" },
    { symbol: "Csus4", tonic: "C", tones: [48, 53, 55], fourth: 60, note: "Csus4: c2 is F, no missing third" },
    { symbol: "C5", tonic: "C", tones: [48, 55], fourth: 67, note: "C5 power chord wraps" },
    { symbol: "Dm7/C", tonic: "C", tones: [50, 53, 57, 60], fourth: 60, note: "slash bass stays a voicing directive" },
    { symbol: "bVII", tonic: "D", tones: [48, 52, 55], fourth: 60, note: "major-relative bVII in D dorian is C major", roman: true },
    { symbol: "V7sus4", tonic: "D", tones: [57, 62, 64, 67], fourth: 67, note: "V7sus4 keeps the suspended fourth", roman: true },
    { symbol: "i7", tonic: "D", tones: [50, 53, 57, 60], fourth: 60, note: "lowercase roman is minor", roman: true },
    { symbol: "IV9", tonic: "D", tones: [55, 59, 62, 65, 69], fourth: 65, note: "uppercase roman with extension", roman: true },
  ])("$note", ({ symbol, tonic, tones, fourth, roman }) => {
    const tonicPc = { C: 0, D: 2 }[tonic] ?? 0;
    const resolved = roman === true ? ChordResolver.resolveRoman(symbol, tonicPc) : ChordResolver.resolveSymbol(symbol);

    expect(resolved).not.toBeNull();

    const composition = ChordResolver.compose(resolved ?? { rootPc: 0, intervals: [], bassPc: null });
    expect(composition.tones).toEqual(tones);

    const wrapped = composition.tones[(4 - 1) % composition.tones.length] ?? 0;
    const octaves = Math.floor((4 - 1) / composition.tones.length);
    expect(wrapped + octaves * 12).toBe(fourth);
  });

  it("leaves slash bass out of the chord tones", () => {
    const resolved = ChordResolver.resolveSymbol("Dm7/C");

    expect(resolved?.bassPc).toBe(0);
    expect(resolved?.intervals).toEqual([0, 3, 7, 10]);
  });

  it("reads altered tensions after the extension", () => {
    const intervals = (symbol: string): readonly number[] | null => ChordResolver.resolveSymbol(symbol)?.intervals ?? null;

    expect(intervals("D7#9")).toEqual([0, 4, 7, 10, 15]);
    expect(intervals("G7(b9)")).toEqual([0, 4, 7, 10, 13]);
    expect(intervals("C9#11")).toEqual([0, 4, 7, 10, 14, 18]);
    expect(intervals("E7#5")).toEqual([0, 4, 8, 10]);
    expect(intervals("D7#7")).toBeNull();
  });

  it("recognizes no-chord bars", () => {
    expect(ChordResolver.isNoChord("NC")).toBe(true);
    expect(ChordResolver.isNoChord("I")).toBe(false);
  });
});
