import { TAKE_SKETCH } from "../Config/TakeSketchConfig";
import type { TakeAnalysis } from "../Interfaces/TakeAnalysis";
import type { TakeAnalysedChord } from "../Types/TakeAnalysedChord";
import type { TakeBarChord } from "../Types/TakeBarChord";
import type { TakeBarGrid } from "./TakeBarGrid";
import { TakePitchSpeller } from "./TakePitchSpeller";

export class TakeHarmony
{
  static bars(analysis: TakeAnalysis, grid: TakeBarGrid, key: { readonly tonic: number; readonly mode: string }): TakeBarChord[]
  {
    return grid.bars.map((bar) => {
      const covering = TakeHarmony.covering(analysis.chords, bar.start, bar.end);

      const scored = covering
        .map(({ chord, share }) => ({ chord, share, score: share * Math.max(0.2, chord.confidence) - (TakePitchSpeller.isDiatonic(chord, key.tonic, key.mode) ? 0 : TAKE_SKETCH.nonDiatonicPenalty) }))
        .sort((left, right) => right.score - left.score);

      const best = scored[0];

      if (best === undefined) {
        return { symbol: "NC", tones: [], second: null, confidence: 0 };
      }

      const second = scored.slice(1).find((entry) => entry.share >= TAKE_SKETCH.secondChordShare && entry.chord.label !== best.chord.label);

      return {
        symbol: TakePitchSpeller.roman(best.chord, key.tonic),
        tones: TakeHarmony.tones(best.chord),
        second: second === undefined ? null : TakePitchSpeller.roman(second.chord, key.tonic),
        confidence: Math.round(best.chord.confidence * Math.min(1, best.share / 0.9) * 100) / 100,
      };
    });
  }

  private static tones(chord: TakeAnalysedChord): number[]
  {
    if (chord.root === null) {
      return [];
    }

    const minor = chord.quality.startsWith("min") || chord.quality.startsWith("dim") || chord.quality.startsWith("hdim");
    const diminished = chord.quality.startsWith("dim") || chord.quality.startsWith("hdim");
    let fifth = diminished ? 6 : 7;

    if (chord.quality === "aug") {
      fifth = 8;
    }

    return [chord.root, (chord.root + (minor ? 3 : 4)) % 12, (chord.root + fifth) % 12];
  }

  private static covering(chords: readonly TakeAnalysedChord[], start: number, end: number): { readonly chord: TakeAnalysedChord; readonly share: number }[]
  {
    const length = Math.max(1e-6, end - start);
    const byLabel = new Map<string, { chord: TakeAnalysedChord; share: number }>();

    for (const chord of chords) {
      const overlap = Math.min(end, chord.end) - Math.max(start, chord.start);

      if (overlap <= 0) {
        continue;
      }

      const entry = byLabel.get(chord.label);

      if (entry === undefined) {
        byLabel.set(chord.label, { chord, share: overlap / length });
        continue;
      }

      entry.share += overlap / length;
    }

    return [...byLabel.values()];
  }
}
