import { RELATIVE_FLOOR_DB, TONE_BANDS, TONE_JUDGED_HZ, TONE_MAX_DB, TONE_STRENGTH } from "@/Application/Audio/Config/AutoMasterConfig";
import { DECISION_STEP_DB, THIRD_OCTAVE_HZ } from "@/Application/Audio/Config/AutoMixConfig";
import type { PeqBand } from "@/Application/Audio/Types/PeqBand";
import type { StemMetrics } from "@/Application/Audio/Types/StemMetrics";

export class AutoMasterTone
{
  static relativeBands(metrics: StemMetrics): number[] | null
  {
    const loudness = metrics.integratedLufs;

    return loudness === null ? null : metrics.bandsDb.map((band) => Math.max(RELATIVE_FLOOR_DB, band - loudness));
  }

  static fit(measured: readonly number[], target: readonly number[], tolerance: readonly number[]): PeqBand[]
  {
    const bands: PeqBand[] = [];

    for (const spec of TONE_BANDS) {
      const excess = AutoMasterTone.excess(measured, target, tolerance).filter((_, index) => (THIRD_OCTAVE_HZ[index] ?? 0) >= spec.fromHz && (THIRD_OCTAVE_HZ[index] ?? 0) <= spec.toHz);
      const mean = excess.reduce((sum, value) => sum + value, 0) / Math.max(1, excess.length);
      const gain = Math.round(Math.max(-TONE_MAX_DB, Math.min(TONE_MAX_DB, -mean * TONE_STRENGTH)) / DECISION_STEP_DB) * DECISION_STEP_DB + 0;

      if (gain !== 0) {
        bands.push({ shape: spec.shape, hz: spec.hz, gainDb: gain, q: spec.q });
      }
    }

    return bands;
  }

  static distanceDb(measured: readonly number[], target: readonly number[], tolerance: readonly number[]): number
  {
    const judged = AutoMasterTone.excess(measured, target, tolerance).filter((_, index) => (THIRD_OCTAVE_HZ[index] ?? 0) >= TONE_JUDGED_HZ[0] && (THIRD_OCTAVE_HZ[index] ?? 0) <= TONE_JUDGED_HZ[1]);

    return Math.sqrt(judged.reduce((sum, value) => sum + value * value, 0) / Math.max(1, judged.length));
  }

  static excess(measured: readonly number[], target: readonly number[], tolerance: readonly number[]): number[]
  {
    return measured.map((value, index) => {
      const difference = value - (target[index] ?? value);
      const allowed = tolerance[index] ?? 0;

      return Math.sign(difference) * Math.max(0, Math.abs(difference) - allowed);
    });
  }
}
