import type { EngineLoad } from "@/Application/Ports/Interfaces/EngineLoad";
import type { EngineSpectrum } from "@/Application/Ports/Interfaces/EngineSpectrum";
import type { EngineTelemetry } from "@/Application/Ports/Interfaces/EngineTelemetry";
import type { PluginInstanceTelemetry } from "@/Application/Ports/Interfaces/PluginInstanceTelemetry";
import type { EngineRealtime } from "@/Application/Ports/Types/EngineRealtime";

export class EngineTelemetryWire
{
  static decode(payload: unknown): EngineTelemetry | null
  {
    if (typeof payload !== "object" || payload === null) {
      return null;
    }

    const record = payload as Record<string, unknown>;
    const frame = EngineTelemetryWire.number(record["frame"]);
    const xruns = EngineTelemetryWire.number(record["xruns"]);
    const callbackMicros = EngineTelemetryWire.number(record["callbackMicros"]);
    const meters = record["meters"];

    if (frame === null || xruns === null || callbackMicros === null || typeof record["playing"] !== "boolean" || typeof record["deviceOk"] !== "boolean" || !Array.isArray(meters)) {
      return null;
    }

    const decodedMeters: number[] = [];

    for (const meter of meters) {
      if (typeof meter !== "number" || !Number.isFinite(meter)) {
        return null;
      }

      decodedMeters.push(meter);
    }

    const rms: number[] = [];

    if (Array.isArray(record["meterRms"])) {
      for (const value of record["meterRms"]) {
        if (typeof value !== "number" || !Number.isFinite(value)) {
          return null;
        }

        rms.push(value);
      }
    }

    return {
      frame,
      playing: record["playing"],
      xruns,
      deviceOk: record["deviceOk"],
      callbackMicros,
      meters: decodedMeters,
      rms,
      plugins: EngineTelemetryWire.plugins(record["plugins"]),
      load: EngineTelemetryWire.load(record["load"]),
      trackLoad: Array.isArray(record["trackLoad"]) ? record["trackLoad"].map((value: unknown) => EngineTelemetryWire.number(value) ?? 0) : [],
      gainReduction: Array.isArray(record["gainReduction"]) ? record["gainReduction"].map((value: unknown) => EngineTelemetryWire.number(value) ?? 0) : [],
      realtime: EngineTelemetryWire.realtime(record["realtime"]),
      spectrum: EngineTelemetryWire.spectrum(record["spectrum"]),
    };
  }

  private static spectrum(value: unknown): EngineSpectrum | null
  {
    if (typeof value !== "object" || value === null) {
      return null;
    }

    const record = value as Record<string, unknown>;
    const pre = EngineTelemetryWire.levels(record["pre"]);
    const post = EngineTelemetryWire.levels(record["post"]);

    return pre === null || post === null ? null : { pre, post };
  }

  private static levels(value: unknown): number[] | null
  {
    if (!Array.isArray(value)) {
      return null;
    }

    const levels: number[] = [];

    for (const entry of value) {
      const level = EngineTelemetryWire.number(entry);

      if (level === null) {
        return null;
      }

      levels.push(level);
    }

    return levels;
  }

  private static load(value: unknown): EngineLoad | null
  {
    if (typeof value !== "object" || value === null) {
      return null;
    }

    const record = value as Record<string, unknown>;
    const average = EngineTelemetryWire.number(record["average"]);
    const p99 = EngineTelemetryWire.number(record["p99"]);
    const peak = EngineTelemetryWire.number(record["peak"]);

    return average === null || p99 === null || peak === null ? null : { average, p99, peak };
  }

  private static realtime(value: unknown): EngineRealtime | null
  {
    return value === "direct" || value === "rtkit" || value === "off" || value === "pending" ? value : null;
  }

  private static plugins(value: unknown): PluginInstanceTelemetry[]
  {
    if (!Array.isArray(value)) {
      return [];
    }

    return value.flatMap((entry: unknown): PluginInstanceTelemetry[] => {
      if (typeof entry !== "object" || entry === null) {
        return [];
      }

      const record = entry as Record<string, unknown>;
      const instance = EngineTelemetryWire.number(record["instance"]);
      const misses = EngineTelemetryWire.number(record["misses"]);
      const cpuPercent = EngineTelemetryWire.number(record["cpuPercent"]);

      if (instance === null || misses === null || cpuPercent === null || typeof record["pluginId"] !== "string" || typeof record["crashed"] !== "boolean") {
        return [];
      }

      const node = typeof record["node"] === "string" ? record["node"] : null;
      const warning = typeof record["warning"] === "string" ? record["warning"] : null;

      return [{ instance, pluginId: record["pluginId"], node, misses, crashed: record["crashed"], cpuPercent, warning, loading: record["loading"] === true }];
    });
  }

  private static number(value: unknown): number | null
  {
    return typeof value === "number" && Number.isFinite(value) ? value : null;
  }
}
