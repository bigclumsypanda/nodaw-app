import { THIRD_OCTAVE_HZ } from "@/Application/Audio/Config/AutoMixConfig";
import type { StemMetrics } from "@/Application/Audio/Types/StemMetrics";

export function stemMetricsFixture(lufs: number, options: { crestDb?: number; bandsDb?: readonly number[]; loudnessRangeLu?: number } = {}): StemMetrics
{
  const crest = options.crestDb ?? 12;

  return {
    integratedLufs: lufs,
    shortTermMaxLufs: lufs + 2,
    peakDb: lufs + crest,
    rmsDb: lufs,
    crestDb: crest,
    loudnessRangeLu: options.loudnessRangeLu ?? 6,
    bandsDb: [...(options.bandsDb ?? THIRD_OCTAVE_HZ.map((hz) => (hz >= 250 && hz <= 4_000 ? lufs - 10 : lufs - 40)))],
    centroidHz: 1_000,
    width: 0.2,
    transientsPerSecond: 2,
  };
}
