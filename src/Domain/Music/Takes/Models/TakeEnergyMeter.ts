import { TAKE_ENERGY } from "../Config/TakeEnergyConfig";
import { TAKE_SKETCH } from "../Config/TakeSketchConfig";
import type { TakeAnalysis } from "../Interfaces/TakeAnalysis";
import type { TakeEnergy } from "../Types/TakeEnergy";
import type { TakeIntensityUnits } from "../Types/TakeIntensityUnits";
import type { TakeRegister } from "../Types/TakeRegister";
import type { TakeSpan } from "../Types/TakeSpan";
import { TakeIntensity } from "./TakeIntensity";

export class TakeEnergyMeter
{
  private readonly analysis: TakeAnalysis;
  private readonly mixReference: number | null;
  private readonly vocalReference: number | null;
  private readonly singer: number | null;
  private readonly units: TakeIntensityUnits;

  constructor(analysis: TakeAnalysis)
  {
    this.analysis = analysis;
    this.mixReference = TakeEnergyMeter.median(analysis.bars.map((bar) => bar.loudness).filter((value) => value > -60));
    this.vocalReference = TakeEnergyMeter.median(analysis.bars.filter((bar) => bar.vocals >= TAKE_SKETCH.vocalBar).map((bar) => bar.vocalLoudness));
    this.singer = TakeEnergyMeter.median(TakeEnergyMeter.voicedBeats(analysis.vocalContour).map((beat) => beat.pitch));

    const sung = analysis.bars.filter((bar) => bar.vocals >= TAKE_SKETCH.vocalBar);

    this.units = TakeIntensity.units({
      mix: analysis.bars.map((bar) => bar.loudness).filter((value) => value > -60),
      vocal: sung.map((bar) => bar.vocalLoudness),
      pitch: sung.map((bar) => this.register([bar])?.median).filter((value) => value !== undefined),
    });
  }

  intensityUnits(): TakeIntensityUnits
  {
    return this.units;
  }

  singerMedian(): number | null
  {
    return this.singer;
  }

  voice(): TakeRegister | null
  {
    return this.register([{ start: 0, end: Infinity }]);
  }

  measure(spans: readonly TakeSpan[]): TakeEnergy
  {
    const overlaps = this.analysis.bars
      .map((bar) => ({ bar, weight: spans.reduce((sum, span) => sum + TakeEnergyMeter.overlap(span, bar), 0) }))
      .filter(({ weight }) => weight > 0);

    const length = spans.reduce((sum, span) => sum + Math.max(0, span.end - span.start), 0);
    const sungTime = spans.reduce((sum, span) => sum + this.analysis.vocalActivity.reduce((inner, active) => inner + TakeEnergyMeter.overlap(span, active), 0), 0);
    const sung = length > 0 ? Math.min(1, sungTime / length) : 0;
    const sungBars = overlaps.filter(({ bar }) => bar.vocals >= TAKE_SKETCH.vocalBar);
    const mix = TakeEnergyMeter.powerMean(overlaps.map(({ bar, weight }) => ({ value: bar.loudness, weight })));
    const vocal = sung < TAKE_SKETCH.vocalBar ? null : TakeEnergyMeter.powerMean(sungBars.map(({ bar, weight }) => ({ value: bar.vocalLoudness, weight })));
    const register = sung < TAKE_SKETCH.vocalBar ? null : this.register(spans);
    const mixDb = mix === null || this.mixReference === null ? null : TakeEnergyMeter.round(mix - this.mixReference);
    const vocalDb = vocal === null || this.vocalReference === null ? null : TakeEnergyMeter.round(vocal - this.vocalReference);
    const height = register === null || this.singer === null ? null : TakeEnergyMeter.round(register.median - this.singer);
    const weights = overlaps.reduce((sum, { weight }) => sum + weight, 0);
    const onsets = weights > 0 ? TakeEnergyMeter.round(overlaps.reduce((sum, { bar, weight }) => sum + bar.onsetDensity * weight, 0) / weights) : null;
    const score = TakeIntensity.score({ mixDb, vocalDb, height }, this.units);

    return { mixDb, vocalDb, sung: TakeEnergyMeter.round(sung), register, height, onsets, score, tier: TakeIntensity.tier(score) };
  }

  sungBeats(spans: readonly TakeSpan[]): TakeAnalysis["vocalContour"]
  {
    return TakeEnergyMeter.voicedBeats(this.analysis.vocalContour).filter((beat) => {
      const middle = (beat.start + beat.end) / 2;

      return spans.some((span) => middle >= span.start && middle < span.end);
    });
  }

  static registerOf(points: readonly { readonly pitch: number; readonly time: number; readonly weight: number; readonly held: boolean }[]): TakeRegister | null
  {
    const sounding = points.filter((point) => point.weight > 0);
    const steady = sounding.some((point) => point.held) ? sounding.filter((point) => point.held) : sounding;
    const sorted = [...steady].sort((left, right) => left.pitch - right.pitch);
    const total = sorted.reduce((sum, point) => sum + point.weight, 0);

    if (sorted.length === 0 || total <= 0) {
      return null;
    }

    const at = (share: number): number => {
      let reached = 0;

      for (const point of sorted) {
        reached += point.weight;

        if (reached >= share * total) {
          return point.pitch;
        }
      }

      return sorted.at(-1)?.pitch ?? 0;
    };

    const [low, high] = TAKE_ENERGY.rangePercentiles;
    const top = sorted.reduce((best, point) => (point.pitch > best.pitch ? point : best));

    return {
      median: TakeEnergyMeter.round(at(0.5)),
      low: TakeEnergyMeter.round(at(low)),
      high: TakeEnergyMeter.round(at(high)),
      peak: { pitch: TakeEnergyMeter.round(top.pitch), time: top.time },
    };
  }

  private register(spans: readonly TakeSpan[]): TakeRegister | null
  {
    return TakeEnergyMeter.registerOf(this.sungBeats(spans).map((beat) => ({ pitch: beat.pitch, time: beat.start, weight: beat.end - beat.start, held: beat.voiced >= 0.5 })));
  }

  private static voicedBeats(contour: TakeAnalysis["vocalContour"]): TakeAnalysis["vocalContour"]
  {
    return contour.filter((beat) => beat.voiced >= TAKE_ENERGY.voicedBeat);
  }

  private static overlap(span: TakeSpan, other: TakeSpan): number
  {
    return Math.max(0, Math.min(span.end, other.end) - Math.max(span.start, other.start));
  }

  private static powerMean(values: readonly { readonly value: number; readonly weight: number }[]): number | null
  {
    const total = values.reduce((sum, { weight }) => sum + weight, 0);

    if (total <= 0) {
      return null;
    }

    return 10 * Math.log10(values.reduce((sum, { value, weight }) => sum + weight * 10 ** (value / 10), 0) / total);
  }

  private static median(values: readonly number[]): number | null
  {
    return values.length === 0 ? null : TakeEnergyMeter.percentile([...values].sort((left, right) => left - right), 0.5);
  }

  private static percentile(sorted: readonly number[], share: number): number
  {
    const position = share * (sorted.length - 1);
    const below = sorted[Math.floor(position)] ?? 0;
    const above = sorted[Math.ceil(position)] ?? below;

    return below + (above - below) * (position - Math.floor(position));
  }

  private static round(value: number): number
  {
    return Math.round(value * 10) / 10;
  }
}
