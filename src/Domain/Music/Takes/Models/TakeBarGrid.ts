import type { TakeAnalysis } from "../Interfaces/TakeAnalysis";

export class TakeBarGrid
{
  readonly bars: readonly { readonly start: number; readonly end: number }[];
  readonly stepsPerBar: number;

  constructor(analysis: TakeAnalysis)
  {
    this.bars = analysis.bars.map((bar) => ({ start: bar.start, end: bar.end }));
    this.stepsPerBar = Math.max(1, analysis.grid.beatsPerBar * (analysis.grid.beatUnit === 8 ? 2 : 4));
  }

  get count(): number
  {
    return this.bars.length;
  }

  barOf(time: number): number
  {
    for (let index = 0; index < this.bars.length; index += 1) {
      const bar = this.bars[index];

      if (bar === undefined) {
        continue;
      }

      const lead = (bar.end - bar.start) / this.stepsPerBar / 2;

      if (time >= bar.start - lead && time < bar.end - lead) {
        return index;
      }
    }

    return -1;
  }

  stepOf(index: number, time: number): number
  {
    const bar = this.bars[index];

    if (bar === undefined) {
      return 0;
    }

    const step = Math.round(((time - bar.start) / (bar.end - bar.start)) * this.stepsPerBar);

    return Math.max(0, Math.min(this.stepsPerBar - 1, step));
  }

  stepSeconds(index: number): number
  {
    const bar = this.bars[index];

    return bar === undefined ? 0.125 : (bar.end - bar.start) / this.stepsPerBar;
  }

  span(from: number, to: number): { readonly start: number; readonly end: number }
  {
    return { start: this.bars[from]?.start ?? 0, end: this.bars[Math.max(from, to - 1)]?.end ?? 0 };
  }
}
