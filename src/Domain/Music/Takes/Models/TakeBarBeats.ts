import { TAKE_CLIP } from "../Config/TakeClipConfig";
import type { TakeAnalysis } from "../Interfaces/TakeAnalysis";

export class TakeBarBeats
{
  static of(analysis: TakeAnalysis): number[]
  {
    const beatsPerBar = analysis.grid.beatsPerBar;
    const lengths = analysis.bars.map((bar) => bar.end - bar.start);
    const typical = [...lengths].sort((left, right) => left - right)[Math.floor(lengths.length / 2)] ?? 0;

    return lengths.map((length, index) => {
      if (typical <= 0 || index === lengths.length - 1 || Math.abs(length / typical - 1) <= TAKE_CLIP.oddBar) {
        return beatsPerBar;
      }

      return Math.max(1, Math.round((length / typical) * beatsPerBar));
    });
  }

  static odd(analysis: TakeAnalysis): { readonly bar: number; readonly beats: number }[]
  {
    return TakeBarBeats.of(analysis).flatMap((beats, index) => (beats === analysis.grid.beatsPerBar ? [] : [{ bar: index + 1, beats }]));
  }
}
