import {
  AUTOMIX_ANCHOR_LUFS,
  COMPRESSOR_THRESHOLD_BELOW_MIDPOINT_DB,
  COMPRESSOR_THRESHOLD_RANGE_DB,
  DECISION_STEP_DB,
  FLAT_CREST_DB,
  MAX_TRIM_DB,
  THIRD_OCTAVE_HZ,
  TILT_MAX_DB,
  TILT_RANGE_HZ,
  TILT_TOLERANCE_DB_PER_OCTAVE,
} from "@/Application/Audio/Config/AutoMixConfig";
import type { AutoMixCompressor } from "@/Application/Audio/Interfaces/AutoMixCompressor";
import type { AutoMixProfile } from "@/Application/Audio/Interfaces/AutoMixProfile";
import type { StemMetrics } from "@/Application/Audio/Types/StemMetrics";

export class AutoMixLevels
{
  static trimDb(metrics: StemMetrics, input: { readonly role: string; readonly profile: AutoMixProfile; readonly staticBaseDb: number; readonly roleTracks: number }): number | null
  {
    const { role, profile, staticBaseDb } = input;
    const offset = profile.loudnessLu[role];
    const stemLufs = metrics.integratedLufs ?? metrics.shortTermMaxLufs;

    if (offset === undefined || offset === null || stemLufs === null) {
      return null;
    }

    const target = AUTOMIX_ANCHOR_LUFS + offset - 10 * Math.log10(Math.max(1, input.roleTracks));

    return AutoMixLevels.bounded(target - stemLufs - staticBaseDb, MAX_TRIM_DB);
  }

  static compressor(metrics: StemMetrics): AutoMixCompressor | null
  {
    const { peakDb, rmsDb, crestDb } = metrics;

    if (peakDb === null || rmsDb === null || crestDb === null) {
      return null;
    }

    if (crestDb < FLAT_CREST_DB) {
      return { kind: "removed", crestDb: AutoMixLevels.round(crestDb) };
    }

    const [low, high] = COMPRESSOR_THRESHOLD_RANGE_DB;
    const threshold = (rmsDb + peakDb) / 2 - COMPRESSOR_THRESHOLD_BELOW_MIDPOINT_DB;

    return { kind: "adaptive", thresholdDb: AutoMixLevels.round(Math.max(low, Math.min(high, threshold))) };
  }

  static tiltDb(metrics: StemMetrics, role: string, profile: AutoMixProfile): number
  {
    const expected = profile.tiltDbPerOctave[role];
    const measured = AutoMixLevels.tilt(metrics.bandsDb);

    if (expected === undefined || measured === null) {
      return 0;
    }

    const deviation = expected - measured;

    if (Math.abs(deviation) < TILT_TOLERANCE_DB_PER_OCTAVE) {
      return 0;
    }

    return AutoMixLevels.bounded(deviation - Math.sign(deviation) * TILT_TOLERANCE_DB_PER_OCTAVE, TILT_MAX_DB);
  }

  static tilt(bandsDb: readonly number[]): number | null
  {
    const points: { x: number; y: number }[] = [];
    const loudest = Math.max(...bandsDb);

    for (const [index, hz] of THIRD_OCTAVE_HZ.entries()) {
      const level = bandsDb[index];

      if (level === undefined || hz < TILT_RANGE_HZ[0] || hz > TILT_RANGE_HZ[1] || level < loudest - 60) {
        continue;
      }

      points.push({ x: Math.log2(hz / 1_000), y: level });
    }

    if (points.length < 4) {
      return null;
    }

    const meanX = points.reduce((sum, point) => sum + point.x, 0) / points.length;
    const meanY = points.reduce((sum, point) => sum + point.y, 0) / points.length;
    const covariance = points.reduce((sum, point) => sum + (point.x - meanX) * (point.y - meanY), 0);
    const variance = points.reduce((sum, point) => sum + (point.x - meanX) ** 2, 0);

    return variance === 0 ? null : covariance / variance;
  }

  static round(value: number): number
  {
    return Math.round(value / DECISION_STEP_DB) * DECISION_STEP_DB + 0;
  }

  private static bounded(value: number, bound: number): number
  {
    return AutoMixLevels.round(Math.max(-bound, Math.min(bound, value)));
  }
}
