export const THEORY_DATA = {
  modeIntervals: {
    ionian: [0, 2, 4, 5, 7, 9, 11],
    major: [0, 2, 4, 5, 7, 9, 11],
    dorian: [0, 2, 3, 5, 7, 9, 10],
    phrygian: [0, 1, 3, 5, 7, 8, 10],
    lydian: [0, 2, 4, 6, 7, 9, 11],
    mixolydian: [0, 2, 4, 5, 7, 9, 10],
    aeolian: [0, 2, 3, 5, 7, 8, 10],
    minor: [0, 2, 3, 5, 7, 8, 10],
    locrian: [0, 1, 3, 5, 6, 8, 10],
  } as Record<string, ReadonlyArray<number>>,

  letterPc: { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 } as Record<string, number>,

  romanBase: { I: 1, II: 2, III: 3, IV: 4, V: 5, VI: 6, VII: 7 } as Record<string, number>,
} as const;
