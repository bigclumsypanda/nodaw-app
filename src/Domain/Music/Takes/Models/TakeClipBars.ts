import { TAKE_CLIP } from "../Config/TakeClipConfig";
import type { TakeAnalysis } from "../Interfaces/TakeAnalysis";
import type { TakeClipInput } from "../Interfaces/TakeClipInput";
import type { TakeBar } from "../Types/TakeBar";
import type { TakeSongBar } from "../Types/TakeSongBar";

export class TakeClipBars
{
  static of(analysis: TakeAnalysis, counts: readonly number[], from: number, count: number): TakeBar[]
  {
    const lengths = analysis.bars.map((bar) => bar.end - bar.start).sort((left, right) => left - right);
    const typical = lengths[Math.floor(lengths.length / 2)] ?? 0;

    return analysis.bars.slice(from, from + count).map((bar, index) => {
      const cut = from + index === analysis.bars.length - 1 && typical > 0 && bar.end - bar.start < TAKE_CLIP.cutBar * typical;
      const beatsPerBar = counts[from + index] ?? analysis.grid.beatsPerBar;
      const step = (cut ? typical : bar.end - bar.start) / beatsPerBar;
      const tracked = analysis.grid.beats.filter((beat) => beat >= bar.start - step / 4 && beat < bar.end - step / 4);
      const even = Array.from({ length: beatsPerBar }, (_, beat) => bar.start + beat * step);
      const beats = !cut && tracked.length === beatsPerBar ? [bar.start, ...tracked.slice(1)] : even;
      const kept = beats.filter((beat, beatIndex) => beat < bar.end && (beatIndex === 0 || beat > (beats[beatIndex - 1] ?? -Infinity)));

      return { beats: kept, end: bar.end, fill: cut ? (bar.end - bar.start) / typical : 1 };
    });
  }

  static stretchWarning(
    input: TakeClipInput,
    take: { readonly tempo: number; readonly from: number; readonly counts: readonly number[] },
    takeBars: readonly TakeBar[],
    songBars: readonly TakeSongBar[],
    warnings: string[],
  ): void
  {
    const { tempo } = take;
    const ratios = takeBars.map((bar, index) => ({ index, ratio: (bar.end - (bar.beats[0] ?? bar.end)) / (bar.fill * (songBars[index]?.seconds ?? 1)), tempo: songBars[index]?.tempo ?? tempo }));
    const worst = ratios.reduce((far, candidate) => (Math.abs(Math.log(candidate.ratio)) > Math.abs(Math.log(far.ratio)) ? candidate : far), { index: -1, ratio: 1, tempo });
    const [low, high] = TAKE_CLIP.naturalRatio;

    if (worst.ratio >= low && worst.ratio <= high) {
      return;
    }

    const takeBar = take.from + worst.index;
    const beats = take.counts[takeBar - 1];
    const songBar = songBars[worst.index];

    if (beats !== undefined && songBar !== undefined && `${beats}` !== songBar.meter.split("/")[0]) {
      const unit = songBar.meter.split("/")[1] ?? "4";

      warnings.push(
        `Take ${input.take.name}'s bar ${takeBar} has ${beats} beats and lands on a ${songBar.meter} bar, so it plays at ${
          worst.ratio.toFixed(2)
        }× its tempo: give the song a ${beats}/${unit} bar there (a one-bar section, set_song sections "turn meter=${beats}/${unit}"); the clip plays on through it.`,
      );

      return;
    }

    warnings.push(`Take ${input.take.name} plays at ${worst.ratio.toFixed(2)}× its tempo (${tempo} → ${worst.tempo} BPM); stretching sounds natural between ${low}× and ${high}×.`);
  }
}
