import { THEORY_DATA } from "../../Theory/Config/TheoryData";

// Scientific pitch: C4 = 60.
export class MidiPitch
{
  static tonicPc(tonic: string): number | null
  {
    const match = /^([a-gA-G])([#b]{0,2})$/.exec(tonic.trim());

    if (match === null) {
      return null;
    }

    const letter = (match[1] ?? "").toLowerCase();
    const base = THEORY_DATA.letterPc[letter];

    if (base === undefined) {
      return null;
    }

    const acc = match[2] ?? "";
    let shift = 0;

    for (const ch of acc) {
      shift += ch === "#" ? 1 : -1;
    }

    return (((base + shift) % 12) + 12) % 12;
  }

  static fromAbsolute(token: string): number | null
  {
    const match = /^([a-gA-G])(#{1,2}|b{1,2}|x{0,1})(-?\d+)$/.exec(token.trim());

    if (match === null) {
      return null;
    }

    const letter = (match[1] ?? "").toLowerCase();
    const base = THEORY_DATA.letterPc[letter];

    if (base === undefined) {
      return null;
    }

    const acc = match[2] ?? "";
    let shift = 0;

    if (acc === "x") {
      shift = 2;
    } else {
      for (const ch of acc) {
        shift += ch === "#" ? 1 : -1;
      }
    }

    const octave = Number(match[3]);
    const pc = (((base + shift) % 12) + 12) % 12;

    return pc + (octave + 1) * 12;
  }

  static pc(midi: number): number
  {
    return (((midi % 12) + 12) % 12);
  }

  static toAbsolute(midi: number): string
  {
    const names = ["c", "c#", "d", "d#", "e", "f", "f#", "g", "g#", "a", "a#", "b"];
    const pc = MidiPitch.pc(midi);
    const octave = Math.floor(midi / 12) - 1;

    return `${names[pc] ?? "c"}${octave}`;
  }
}
