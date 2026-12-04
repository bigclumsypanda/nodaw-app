import { TAKE_ENERGY } from "../Config/TakeEnergyConfig";
import type { TakeIntensityUnits } from "../Types/TakeIntensityUnits";
import type { TakeTier } from "../Types/TakeTier";

export class TakeIntensity
{
  static score(input: { readonly mixDb: number | null; readonly vocalDb: number | null; readonly height: number | null }, units: TakeIntensityUnits): number
  {
    const mix = TakeIntensity.unit(input.mixDb, units.mix);

    if (input.vocalDb === null) {
      return mix;
    }

    const vocal = TakeIntensity.unit(input.vocalDb, units.vocal);

    if (input.height === null) {
      return (mix + vocal) / 2;
    }

    const weights = TAKE_ENERGY.sungWeights;

    return weights.mix * mix + weights.vocal * vocal + weights.pitch * TakeIntensity.unit(input.height, units.pitch);
  }

  static units(spread: { readonly mix: readonly number[]; readonly vocal: readonly number[]; readonly pitch: readonly number[] }): TakeIntensityUnits
  {
    const unit = (values: readonly number[], bounds: { readonly min: number; readonly max: number }): number => {
      const mean = values.reduce((sum, value) => sum + value, 0) / Math.max(1, values.length);
      const deviation = Math.sqrt(values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / Math.max(1, values.length));

      return values.length < 2 ? bounds.max : Math.max(bounds.min, Math.min(bounds.max, TAKE_ENERGY.spreadUnits * deviation));
    };

    return { mix: unit(spread.mix, TAKE_ENERGY.mixUnitDb), vocal: unit(spread.vocal, TAKE_ENERGY.vocalUnitDb), pitch: unit(spread.pitch, TAKE_ENERGY.pitchUnit) };
  }

  static tier(score: number): TakeTier
  {
    const tiers = TAKE_ENERGY.tiers;

    if (score < tiers.mid) {
      return "low";
    }

    if (score < tiers.high) {
      return "mid";
    }

    return score < tiers.peak ? "high" : "peak";
  }

  static tierBlock(score: number): string
  {
    const { mid, high, peak } = TAKE_ENERGY.tiers;

    if (score < mid) {
      return score < mid - (high - mid) / 2 ? "▁" : "▂";
    }

    if (score < high) {
      return score < (mid + high) / 2 ? "▃" : "▄";
    }

    if (score < peak) {
      return score < (high + peak) / 2 ? "▅" : "▆";
    }

    return score < peak + (peak - high) / 2 ? "▇" : "█";
  }

  static block(score: number): string
  {
    const range = TAKE_ENERGY.blockRange;
    const blocks = TAKE_ENERGY.blocks;
    const level = Math.round(((Math.max(-range, Math.min(range, score)) + range) / (2 * range)) * (blocks.length - 1));

    return blocks[level] ?? "▁";
  }

  static rank(tier: TakeTier): number
  {
    return ["low", "mid", "high", "peak"].indexOf(tier);
  }

  private static unit(value: number | null, unit: number): number
  {
    return value === null ? 0 : Math.max(-TAKE_ENERGY.unitCap, Math.min(TAKE_ENERGY.unitCap, value / unit));
  }
}
