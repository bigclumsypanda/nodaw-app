import { TONE_JUDGED_HZ } from "@/Application/Audio/Config/AutoMasterConfig";
import { THIRD_OCTAVE_HZ } from "@/Application/Audio/Config/AutoMixConfig";
import type { AutoMasterReport } from "@/Application/Audio/Interfaces/AutoMasterReport";
import { AutoMasterTone } from "@/Application/Audio/Models/AutoMasterTone";

import { TONAL_DISTANCE_NAMED_BANDS } from "../Config/ListenFindingsConfig";
import type { ListenFinding } from "../Interfaces/ListenFinding";

export class ListenTonalDistance
{
  static finding(master: AutoMasterReport | null, location: ListenFinding["location"]): ListenFinding | null
  {
    if (master === null || master.measuredBandsDb === null) {
      return null;
    }

    const excess = AutoMasterTone.excess(master.measuredBandsDb, master.targetBandsDb, master.toleranceDb);

    const named = excess
      .map((value, index) => ({ value, hz: THIRD_OCTAVE_HZ[index] ?? 0 }))
      .filter((band) => band.hz >= TONE_JUDGED_HZ[0] && band.hz <= TONE_JUDGED_HZ[1] && Math.abs(band.value) >= 1)
      .sort((left, right) => Math.abs(right.value) - Math.abs(left.value))
      .slice(0, TONAL_DISTANCE_NAMED_BANDS);

    const overall = AutoMasterTone.distanceDb(master.measuredBandsDb, master.targetBandsDb, master.toleranceDb);
    const against = master.reference === null ? `the ${master.profile} curve` : `reference ${master.reference}`;
    const bands = named.map((band) => `${band.value > 0 ? "+" : ""}${band.value.toFixed(1)} dB at ${band.hz} Hz`).join(", ");
    const eq = master.bands.length === 0 ? "no automatic EQ" : `automatic EQ ${master.bands.map((band) => `${band.gainDb > 0 ? "+" : ""}${band.gainDb} dB @ ${band.hz} Hz`).join(", ")}`;
    const after = ListenTonalDistance.throughMaster(master);

    return {
      id: "tonal-distance",
      class: "observation",
      location,
      evidence: `tonal balance vs ${against}: ${overall.toFixed(1)} dB off overall${bands === "" ? ", inside the tolerance" : ` (${bands})`}; ${eq}${after}`,
      confidence: 0.6,
    };
  }

  private static throughMaster(master: AutoMasterReport): string
  {
    if (master.masteredBandsDb === null) {
      return "";
    }

    const distance = AutoMasterTone.distanceDb(master.masteredBandsDb, master.targetBandsDb, master.toleranceDb);

    return `; through the master (automatic EQ, glue, master chain): ${distance.toFixed(1)} dB off`;
  }
}
