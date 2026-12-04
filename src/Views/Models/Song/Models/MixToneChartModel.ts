import { TONE_JUDGED_HZ } from "@/Application/Audio/Config/AutoMasterConfig";
import { THIRD_OCTAVE_HZ } from "@/Application/Audio/Config/AutoMixConfig";
import type { AutoMasterReport } from "@/Application/Audio/Interfaces/AutoMasterReport";

import type { ToneChartRow } from "../Types/ToneChartRow";

export class MixToneChartModel
{
  static rows(master: AutoMasterReport): ToneChartRow[]
  {
    const rows: ToneChartRow[] = [];

    for (const [index, hz] of THIRD_OCTAVE_HZ.entries()) {
      const target = master.targetBandsDb[index];
      const tolerance = master.toleranceDb[index] ?? 0;

      if (target === undefined || hz < TONE_JUDGED_HZ[0] || hz > TONE_JUDGED_HZ[1]) {
        continue;
      }

      rows.push({ label: MixToneChartModel.label(hz), band: [target - tolerance, target + tolerance], target, measured: master.measuredBandsDb?.[index] ?? null });
    }

    return rows;
  }

  static domain(rows: readonly ToneChartRow[]): [number, number]
  {
    const values = rows.flatMap((row) => (row.measured === null ? [...row.band] : [...row.band, row.measured]));
    const low = Math.floor((Math.min(...values) - 2) / 5) * 5;
    const high = Math.ceil((Math.max(...values) + 2) / 5) * 5;

    return values.length === 0 ? [-40, 0] : [low, high];
  }

  private static label(hz: number): string
  {
    return hz >= 1_000 ? `${hz / 1_000}k` : String(hz);
  }
}
