import type { EngineLoad } from "@/Application/Ports/Interfaces/EngineLoad";

import { CPU_LOAD_CRITICAL, CPU_METER_CRITICAL, CPU_METER_WARNING } from "../Config/EngineLoadConfig";
import type { AppCpuView } from "../Interfaces/AppCpuView";
import type { CpuMeterValue } from "../Interfaces/CpuMeterValue";

export class CpuMeterReading
{
  static of(playback: EngineLoad | null, app: AppCpuView): CpuMeterValue | null
  {
    if (playback === null && app.now === null) {
      return null;
    }

    const value = Math.max(playback?.average ?? 0, app.now ?? 0);
    const peak = Math.max(playback?.peak ?? 0, app.peak ?? 0, value);

    if (value >= CPU_METER_CRITICAL) {
      return { value, peak, level: "critical" };
    }

    return { value, peak, level: value >= CPU_METER_WARNING || (playback?.p99 ?? 0) >= CPU_LOAD_CRITICAL ? "warning" : "ok" };
  }
}
