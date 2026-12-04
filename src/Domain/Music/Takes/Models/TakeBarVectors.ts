import { TAKE_BAR_WEIGHTS } from "../Config/TakeSketchConfig";
import type { TakeAnalysis } from "../Interfaces/TakeAnalysis";
import type { TakeBarChord } from "../Types/TakeBarChord";
import { TakeVectors } from "./TakeVectors";

export class TakeBarVectors
{
  static of(analysis: TakeAnalysis, chords: readonly TakeBarChord[]): number[][]
  {
    const bars = analysis.bars;
    const timbreBands = bars[0]?.timbre.length ?? 0;
    const timbre = Array.from({ length: timbreBands }, (_, band) => TakeVectors.zscores(bars.map((bar) => bar.timbre[band] ?? 0)));
    const loudness = TakeVectors.zscores(bars.map((bar) => bar.loudness));
    const onsets = TakeVectors.zscores(bars.map((bar) => bar.onsetDensity));

    return bars.map((bar, index) => {
      const chordTones = new Array<number>(12).fill(0);

      for (const tone of chords[index]?.tones ?? []) {
        chordTones[tone] = 1;
      }

      const barTimbre = timbre.map((band) => band[index] ?? 0);

      return [
        ...TakeBarVectors.block(bar.chroma, TAKE_BAR_WEIGHTS.chroma),
        ...TakeBarVectors.block(chordTones, TAKE_BAR_WEIGHTS.chord),
        ...TakeBarVectors.block(barTimbre, TAKE_BAR_WEIGHTS.timbre),
        TAKE_BAR_WEIGHTS.loudness * (loudness[index] ?? 0) * 0.5,
        TAKE_BAR_WEIGHTS.vocals * (bar.vocals * 2 - 1),
        TAKE_BAR_WEIGHTS.onsets * (onsets[index] ?? 0) * 0.5,
      ];
    });
  }

  private static block(values: readonly number[], weight: number): number[]
  {
    return TakeVectors.unit(values).map((value) => value * weight);
  }
}
