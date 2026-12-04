import type { EngineTelemetry } from "@/Application/Ports/Interfaces/EngineTelemetry";

export class WebEngineTelemetryDecoder
{
  static decode(record: Record<string, unknown>): EngineTelemetry | null
  {
    const frame = typeof record["frame"] === "number" && Number.isFinite(record["frame"]) ? record["frame"] : null;
    const meters = record["meters"];

    if (frame === null || typeof record["playing"] !== "boolean" || !Array.isArray(meters)) {
      return null;
    }

    const decoded: number[] = [];

    for (const meter of meters) {
      if (typeof meter !== "number" || !Number.isFinite(meter)) {
        return null;
      }

      decoded.push(meter);
    }

    return {
      frame,
      playing: record["playing"],
      xruns: 0,
      deviceOk: true,
      callbackMicros: 0,
      meters: decoded,
      rms: [],
      plugins: [],
      load: null,
      trackLoad: [],
      gainReduction: [],
      realtime: null,
      spectrum: null,
    };
  }
}
