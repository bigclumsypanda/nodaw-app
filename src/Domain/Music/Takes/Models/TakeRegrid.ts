import { TAKE_REGRID } from "../Config/TakeSketchConfig";
import type { TakeAnalysis } from "../Interfaces/TakeAnalysis";
import type { TakeBarFeatures } from "../Types/TakeBarFeatures";
import type { TakeMeter } from "../Types/TakeMeter";
import { TakeBarBeats } from "./TakeBarBeats";

export class TakeRegrid
{
  static retempo(analysis: TakeAnalysis, tempo: number): TakeAnalysis | null
  {
    const grid = analysis.grid;
    const ratio = tempo / grid.tempo;
    const factor = [2, 0.5].find((candidate) => Math.abs(ratio / candidate - 1) <= TAKE_REGRID.tempoTolerance);

    if (factor === undefined || analysis.bars.length === 0) {
      return null;
    }

    if (factor === 2) {
      const counts = TakeBarBeats.of(analysis);

      const bars = analysis.bars.flatMap((bar, index) => {
        const pieces = Math.max(1, Math.round(((counts[index] ?? grid.beatsPerBar) * 2) / grid.beatsPerBar));
        const step = (bar.end - bar.start) / pieces;

        return Array.from({ length: pieces }, (_, piece) => TakeRegrid.bar(analysis.bars, bar.start + piece * step, bar.start + (piece + 1) * step));
      });

      return { ...analysis, grid: { ...grid, beats: TakeRegrid.inUnit(grid.beats, 4, 8), tempo: grid.tempo * 2 }, bars };
    }

    const bars: TakeBarFeatures[] = [];

    for (let index = 0; index < analysis.bars.length; index += 2) {
      const start = analysis.bars[index]?.start ?? 0;

      bars.push(TakeRegrid.bar(analysis.bars, start, analysis.bars[index + 1]?.end ?? analysis.bars[index]?.end ?? start));
    }

    return { ...analysis, grid: { ...grid, beats: TakeRegrid.inUnit(grid.beats, 8, 4), tempo: grid.tempo / 2 }, bars };
  }

  static apply(analysis: TakeAnalysis, meter: TakeMeter): TakeAnalysis | null
  {
    const grid = analysis.grid;
    const unit = meter.beatUnit === 8 ? 8 : 4;

    if (meter.beatsPerBar === grid.beatsPerBar && unit === grid.beatUnit) {
      return analysis;
    }

    const perBar = (meter.beatsPerBar * grid.beatUnit) / unit;
    const first = analysis.bars[0]?.start;

    if (!Number.isInteger(perBar) || perBar < 1 || first === undefined || grid.beats.length < 2) {
      return null;
    }

    const beats = TakeRegrid.beatsFrom(grid.beats, first, analysis.durationSeconds);
    const bars: TakeBarFeatures[] = [];

    for (let index = 0; index < beats.length - 1; index += perBar) {
      const start = beats[index] ?? first;
      const end = beats[Math.min(index + perBar, beats.length - 1)] ?? analysis.durationSeconds;

      if (end - start > 1e-3) {
        bars.push(TakeRegrid.bar(analysis.bars, start, end));
      }
    }

    return {
      ...analysis,
      grid: { ...grid, beats: TakeRegrid.inUnit(grid.beats, grid.beatUnit, unit), beatsPerBar: meter.beatsPerBar, beatUnit: unit },
      bars,
    };
  }

  private static beatsFrom(beats: readonly number[], first: number, duration: number): number[]
  {
    const intervals = beats.slice(1).map((beat, index) => beat - (beats[index] ?? beat)).sort((left, right) => left - right);
    const median = Math.max(0.1, intervals[Math.floor(intervals.length / 2)] ?? 0.5);
    const from = beats.filter((beat) => beat >= first - median / 2);

    while ((from.at(-1) ?? first) + median <= duration + median / 2) {
      from.push((from.at(-1) ?? first) + median);
    }

    return from;
  }

  private static inUnit(beats: readonly number[], from: number, to: number): readonly number[]
  {
    if (from === to) {
      return beats;
    }

    if (to === 8) {
      return beats.flatMap((beat, index) => {
        const next = beats[index + 1];

        return next === undefined ? [beat] : [beat, (beat + next) / 2];
      });
    }

    return beats.filter((_, index) => index % 2 === 0);
  }

  private static bar(bars: readonly TakeBarFeatures[], start: number, end: number): TakeBarFeatures
  {
    const overlaps = bars.map((bar) => ({ bar, weight: Math.max(0, Math.min(end, bar.end) - Math.max(start, bar.start)) })).filter(({ weight }) => weight > 0);
    const total = overlaps.reduce((sum, { weight }) => sum + weight, 0) || 1;
    const mean = (pick: (bar: TakeBarFeatures) => number): number => overlaps.reduce((sum, { bar, weight }) => sum + pick(bar) * weight, 0) / total;
    const vector = (pick: (bar: TakeBarFeatures) => readonly number[], size: number): number[] => Array.from({ length: size }, (_, index) => mean((bar) => pick(bar)[index] ?? 0));
    const middle = (start + end) / 2;
    const under = bars.find((bar) => bar.start <= middle && middle < bar.end) ?? overlaps[0]?.bar;

    return {
      start,
      end,
      chroma: vector((bar) => bar.chroma, 12),
      chord: under?.chord ?? "N",
      timbre: vector((bar) => bar.timbre, under?.timbre.length ?? 20),
      loudness: mean((bar) => bar.loudness),
      vocalLoudness: mean((bar) => bar.vocalLoudness),
      vocals: mean((bar) => bar.vocals),
      onsetDensity: mean((bar) => bar.onsetDensity),
    };
  }
}
