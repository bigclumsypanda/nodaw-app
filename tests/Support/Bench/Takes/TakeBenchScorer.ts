import type { TakeAnalysis } from "@/Domain/Music/Takes/Interfaces/TakeAnalysis";
import type { TakeSketch } from "@/Domain/Music/Takes/Interfaces/TakeSketch";
import { TakeBarGrid } from "@/Domain/Music/Takes/Models/TakeBarGrid";
import { TakeHarmony } from "@/Domain/Music/Takes/Models/TakeHarmony";
import { TakePitchSpeller } from "@/Domain/Music/Takes/Models/TakePitchSpeller";

import { TAKE_BENCH_TOLERANCE } from "./Config/TakeBenchConfig";
import type { TakeBenchResult } from "./TakeBenchResult";
import type { TakeBenchTruth } from "./TakeBenchTruth";

export class TakeBenchScorer
{
  static score(song: string, truth: TakeBenchTruth, analysis: TakeAnalysis, sketch: TakeSketch): TakeBenchResult
  {
    const minor = TakePitchSpeller.isMinorMode(analysis.key.mode);
    const meter = `${analysis.grid.beatsPerBar}/${analysis.grid.beatUnit === 8 ? 8 : 4}`;
    const truthMeter = `${truth.beatsPerBar}/${truth.beatUnit}`;
    const relativeTonic = (truth.tonic + (truth.minor ? 3 : 9)) % 12;

    return {
      song,
      tempo: { truth: truth.tempo, found: analysis.grid.tempo, ok: Math.abs(analysis.grid.tempo - truth.tempo) <= TAKE_BENCH_TOLERANCE.tempo },
      meter: { truth: truthMeter, found: meter, ok: meter === truthMeter },
      key: {
        truth: TakePitchSpeller.key(truth.tonic, truth.minor ? "minor" : "major"),
        found: TakePitchSpeller.key(analysis.key.tonic, minor ? "minor" : "major"),
        ok: analysis.key.tonic === truth.tonic && minor === truth.minor,
        relative: analysis.key.tonic === relativeTonic && minor !== truth.minor,
      },
      chords: TakeBenchScorer.chords(truth, analysis),
      boundaries: TakeBenchScorer.boundaries(truth, analysis, sketch),
      kick: TakeBenchScorer.onsets(truth.kicks, analysis.drums.filter((hit) => hit.lane === "k").map((hit) => hit.time)),
      snare: TakeBenchScorer.onsets(truth.snares, analysis.drums.filter((hit) => hit.lane === "s").map((hit) => hit.time)),
      form: sketch.sections.map((section) => `${section.name}:${section.bars}`).join(" "),
    };
  }

  private static chords(truth: TakeBenchTruth, analysis: TakeAnalysis): TakeBenchResult["chords"]
  {
    const key = { tonic: analysis.key.tonic, mode: TakePitchSpeller.isMinorMode(analysis.key.mode) ? "minor" : "major" };
    const found = TakeHarmony.bars(analysis, new TakeBarGrid(analysis), key);
    let bars = 0;
    let root = 0;
    let exact = 0;

    for (const [index, bar] of analysis.bars.entries()) {
      const expected = truth.chords[Math.floor((bar.start + bar.end) / 2 / truth.barSeconds)];
      const tones = found[index]?.tones ?? [];

      if (expected === null || expected === undefined) {
        continue;
      }

      bars += 1;

      if (tones[0] !== expected.root) {
        continue;
      }

      root += 1;

      const third = tones[1] === undefined ? null : (tones[1] - tones[0] + 12) % 12;

      if (expected.third === null || third === expected.third) {
        exact += 1;
      }
    }

    return { bars, root: TakeBenchScorer.share(root, bars), exact: TakeBenchScorer.share(exact, bars) };
  }

  private static boundaries(truth: TakeBenchTruth, analysis: TakeAnalysis, sketch: TakeSketch): TakeBenchResult["boundaries"]
  {
    const found = sketch.sections.slice(1).map((section) => Math.round((analysis.bars[section.startBar - 1]?.start ?? 0) / truth.barSeconds));
    const matched = TakeBenchScorer.matches(truth.boundaries, found, TAKE_BENCH_TOLERANCE.boundaryBars);

    return { truth: truth.boundaries, found, f: TakeBenchScorer.fMeasure(matched, truth.boundaries.length, found.length) };
  }

  private static onsets(truth: readonly number[], found: readonly number[]): number | null
  {
    return truth.length === 0 ? null : TakeBenchScorer.fMeasure(TakeBenchScorer.matches(truth, found, TAKE_BENCH_TOLERANCE.onsetSeconds), truth.length, found.length);
  }

  private static matches(truth: readonly number[], found: readonly number[], tolerance: number): number
  {
    const used = new Set<number>();
    let count = 0;

    for (const expected of truth) {
      const index = found.findIndex((value, at) => !used.has(at) && Math.abs(value - expected) <= tolerance);

      if (index !== -1) {
        used.add(index);
        count += 1;
      }
    }

    return count;
  }

  private static fMeasure(matched: number, truth: number, found: number): number
  {
    if (truth === 0 && found === 0) {
      return 1;
    }

    return TakeBenchScorer.share(2 * matched, truth + found);
  }

  private static share(part: number, whole: number): number
  {
    return whole === 0 ? 0 : Math.round((part / whole) * 1000) / 1000;
  }
}
