import { THEORY_DATA } from "../../Theory/Config/TheoryData";

export class TakePitchSpeller
{
  // The tritone is `bV` and slash basses use flats: `#` starts a comment on a chords line.
  private static readonly NUMERALS: readonly string[] = ["I", "bII", "II", "bIII", "III", "IV", "bV", "V", "bVI", "VI", "bVII", "VII"];
  private static readonly SHARPS: readonly string[] = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
  private static readonly FLATS: readonly string[] = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"];
  private static readonly ACCIDENTALS: Readonly<Record<number, string>> = { 1: "#", [-1]: "b" };
  private static readonly MINOR_MODES: ReadonlySet<string> = new Set(["minor", "aeolian", "dorian", "phrygian", "locrian"]);
  private static readonly FLAT_MAJOR_TONICS: ReadonlySet<number> = new Set([5, 10, 3, 8, 1]);
  private static readonly QUALITIES: Readonly<Record<string, readonly [boolean, string]>> = {
    maj: [false, ""],
    min: [true, ""],
    "7": [false, "7"],
    maj7: [false, "maj7"],
    min7: [true, "7"],
    "9": [false, "9"],
    maj9: [false, "maj9"],
    min9: [true, "9"],
    "11": [false, "11"],
    "13": [false, "13"],
    dim: [true, "dim"],
    dim7: [true, "dim7"],
    hdim7: [true, "m7b5"],
    aug: [false, "aug"],
    sus2: [false, "sus2"],
    sus4: [false, "sus4"],
    "sus4(b7)": [false, "7sus4"],
  };

  static roman(chord: { readonly root: number | null; readonly quality: string; readonly bass: number | null }, tonic: number): string
  {
    if (chord.root === null) {
      return "NC";
    }

    const [minor, suffix] = TakePitchSpeller.QUALITIES[chord.quality] ?? [false, ""];
    const numeral = TakePitchSpeller.NUMERALS[TakePitchSpeller.offset(chord.root, tonic)] ?? "I";
    const cased = minor ? numeral.toLowerCase() : numeral;
    const slash = chord.bass === null || chord.bass === chord.root ? "" : `/${TakePitchSpeller.FLATS[chord.bass % 12] ?? "C"}`;

    return `${cased}${suffix}${slash}`;
  }

  static isDiatonic(chord: { readonly root: number | null; readonly quality: string }, tonic: number, mode: string): boolean
  {
    if (chord.root === null) {
      return true;
    }

    const scale = TakePitchSpeller.scale(mode);
    const degree = scale.indexOf(TakePitchSpeller.offset(chord.root, tonic));

    if (degree === -1) {
      return false;
    }

    const third = (scale[(degree + 2) % 7] ?? 0) - (scale[degree] ?? 0);
    const minorThird = ((third % 12) + 12) % 12 === 3;
    const [minor] = TakePitchSpeller.QUALITIES[chord.quality] ?? [false, ""];
    const harmonicDominant = TakePitchSpeller.isMinorMode(mode) && degree === 4 && !minor;

    return minor === minorThird || harmonicDominant;
  }

  static degree(midi: number, tonic: number, mode: string, octave: number): string
  {
    const scale = TakePitchSpeller.scale(mode);
    const offset = TakePitchSpeller.offset(midi, tonic);
    const [degree, alter] = TakePitchSpeller.degreeOf(offset, scale, TakePitchSpeller.isMinorMode(mode));
    const base = 60 + tonic + (scale[degree - 1] ?? 0) + alter + octave * 12;
    const shift = Math.round((midi - base) / 12);
    const marks = shift >= 0 ? "'".repeat(shift) : ",".repeat(-shift);

    return `${TakePitchSpeller.ACCIDENTALS[alter] ?? ""}${degree}${marks}`;
  }

  static clipOctave(pitches: readonly number[], tonic: number): number
  {
    const counts = new Map<number, number>();

    for (const pitch of pitches) {
      const octave = Math.floor((pitch - (60 + tonic)) / 12);

      counts.set(octave, (counts.get(octave) ?? 0) + 1);
    }

    return [...counts].sort((left, right) => right[1] - left[1] || left[0] - right[0])[0]?.[0] ?? 0;
  }

  static noteName(pitchClass: number, tonic: number, mode: string): string
  {
    const minor = TakePitchSpeller.isMinorMode(mode);
    const relativeMajor = minor ? (tonic + 3) % 12 : tonic;
    const flats = TakePitchSpeller.FLAT_MAJOR_TONICS.has(relativeMajor) || (minor && relativeMajor === 6);
    const names = flats ? TakePitchSpeller.FLATS : TakePitchSpeller.SHARPS;

    return names[((pitchClass % 12) + 12) % 12] ?? "C";
  }

  static key(tonic: number, mode: string): string
  {
    return `${TakePitchSpeller.noteName(tonic, tonic, mode)}:${TakePitchSpeller.isMinorMode(mode) ? "minor" : "major"}`;
  }

  static isMinorMode(mode: string): boolean
  {
    return TakePitchSpeller.MINOR_MODES.has(mode);
  }

  private static scale(mode: string): readonly number[]
  {
    return THEORY_DATA.modeIntervals[TakePitchSpeller.isMinorMode(mode) ? "minor" : "major"] ?? [0, 2, 4, 5, 7, 9, 11];
  }

  private static offset(pitch: number, tonic: number): number
  {
    return (((pitch - tonic) % 12) + 12) % 12;
  }

  private static degreeOf(offset: number, scale: readonly number[], minor: boolean): readonly [number, number]
  {
    const exact = scale.indexOf(offset);

    if (exact !== -1) {
      return [exact + 1, 0];
    }

    const below = scale.indexOf((offset + 11) % 12) + 1;
    const above = scale.indexOf((offset + 1) % 12) + 1;
    const sharpFits = below === 4 || (minor && [3, 6, 7].includes(below));

    if (above > 1 && !sharpFits) {
      return [above, -1];
    }

    return [below, 1];
  }
}
