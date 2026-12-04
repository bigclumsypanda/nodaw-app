import { describe, expect, it } from "vitest";

import { STRING_TUNINGS } from "@/Domain/Music/Theory/Config/StringTunings";
import { ChordResolver } from "@/Domain/Music/Theory/Models/ChordResolver";
import { FretboardVoicer } from "@/Domain/Music/Theory/Models/FretboardVoicer";
import { MidiPitch } from "@/Domain/Music/Theory/Models/MidiPitch";

const voice = (symbol: string) => {
  const chord = ChordResolver.resolveSymbol(symbol);

  if (chord === null) {
    throw new Error(symbol);
  }

  return { chord, voicing: FretboardVoicer.voice(chord, STRING_TUNINGS.standard, null) };
};

describe("FretboardVoicer", () => {
  it("finds the open shapes a guitarist plays", () => {
    expect(voice("C").voicing?.midis).toEqual([48, 52, 55, 60, 64]);
    expect(voice("G").voicing?.midis.slice(0, 3)).toEqual([43, 47, 50]);
    expect(voice("Em").voicing?.midis).toEqual([40, 47, 52, 55, 59, 64]);
    expect(voice("D").voicing?.midis).toEqual([50, 57, 62, 66]);
  });

  it("keeps every shape playable: root in the bass, a four-fret span, at most six strings, every essential tone", () => {
    for (const symbol of ["F", "Bm", "F#m7", "Bbmaj7", "Ab", "C#m", "E7", "Dm7", "G/B", "Cadd9", "A7sus4", "Ebm", "Bdim"]) {
      const { chord, voicing } = voice(symbol);
      const fretted = voicing?.frets.filter((fret) => fret > 0) ?? [];

      expect(voicing, symbol).not.toBeNull();
      expect(MidiPitch.pc(voicing?.midis[0] ?? -1), symbol).toBe(chord.bassPc ?? chord.rootPc);
      expect(voicing?.midis.length, symbol).toBeLessThanOrEqual(6);
      expect(voicing?.midis.length, symbol).toBeGreaterThanOrEqual(3);
      expect(Math.max(...fretted) - Math.min(...fretted), symbol).toBeLessThan(4);
      expect(new Set(voicing?.strings).size, symbol).toBe(voicing?.strings.length);

      const pcs = new Set(voicing?.midis.map((midi) => MidiPitch.pc(midi)));

      for (const interval of chord.intervals.filter((candidate) => candidate !== 7 && candidate <= 12)) {
        expect(pcs.has(MidiPitch.pc(chord.rootPc + interval)), `${symbol} +${interval}`).toBe(true);
      }
    }
  });
});
