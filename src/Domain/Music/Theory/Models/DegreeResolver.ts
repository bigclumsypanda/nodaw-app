import { THEORY_DATA } from "../../Theory/Config/TheoryData";
import { MidiPitch } from "../../Theory/Models/MidiPitch";
import type { ChordComposition, DegreeOutcome, PitchReference } from "../../Theory/Types/TheoryTypes";

export class DegreeResolver
{
  static parseToken(token: string): PitchReference | null
  {
    const chordTone = /^c(\d+)([',]*)$/.exec(token);

    if (chordTone !== null) {
      return { space: "chordTone", ordinal: Number(chordTone[1]), octaveShift: DegreeResolver.countOctaves(chordTone[2] ?? "") };
    }

    const degree = /^([#b]?)([1-8])([',]*)$/.exec(token);

    if (degree !== null) {
      const alterText = degree[1] ?? "";
      let alter = 0;

      if (alterText === "#") {
        alter = 1;
      }

      if (alterText === "b") {
        alter = -1;
      }

      return { space: "degree", degree: Number(degree[2]), alter, octaveShift: DegreeResolver.countOctaves(degree[3] ?? "") };
    }

    const absolute = MidiPitch.fromAbsolute(token);

    if (absolute !== null) {
      return { space: "absolute", midi: absolute };
    }

    return null;
  }

  static resolveDegree(ref: Extract<PitchReference, { space: "degree" }>, tonicPc: number, mode: string, useMajor: boolean): DegreeOutcome
  {
    const table = useMajor ? THEORY_DATA.modeIntervals["major"] : THEORY_DATA.modeIntervals[mode.toLowerCase()];

    if (table === undefined) {
      return { ok: false, message: `Unknown mode \`${mode}\`.`, hint: "Supported modes: ionian/major, dorian, phrygian, lydian, mixolydian, aeolian/minor, locrian." };
    }

    const degree = ref.degree === 8 ? 1 : ref.degree;
    const base = table[degree - 1];

    if (base === undefined) {
      return { ok: false, message: `Degree \`${ref.degree}\` is out of range.`, hint: "Melody degrees are `1…7` (`8` is accepted as an alias of `1'`); chord tones use the `cN` space." };
    }

    const extraOctave = ref.degree === 8 ? 1 : 0;
    const tonicMidi = tonicPc + 60;
    const midi = tonicMidi + base + ref.alter + (ref.octaveShift + extraOctave) * 12;

    return { ok: true, midi };
  }

  static resolveChordTone(ref: Extract<PitchReference, { space: "chordTone" }>, composition: ChordComposition): DegreeOutcome
  {
    if (ref.ordinal < 1) {
      return { ok: false, message: `Chord tone \`c${ref.ordinal}\` is out of range.`, hint: "Chord tones start at `c1` (the root); beyond the top tone they wrap an octave up." };
    }

    const tones = composition.tones;

    if (tones.length === 0) {
      return { ok: false, message: "Chord has no tones to reference.", hint: "Check the chord symbol; `NC` bars carry no harmony." };
    }

    const index = ref.ordinal - 1;
    const base = tones[index % tones.length] ?? tones[0] ?? composition.rootMidi;
    const wraps = Math.floor(index / tones.length);
    const midi = base + (wraps + ref.octaveShift) * 12;

    return { ok: true, midi };
  }

  private static countOctaves(marks: string): number
  {
    let shift = 0;

    for (const ch of marks) {
      shift += ch === "'" ? 1 : -1;
    }

    return shift;
  }
}
