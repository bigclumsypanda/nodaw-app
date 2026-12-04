import type { EngineRealtime } from "../Types/EngineRealtime";
import type { EngineLoad } from "./EngineLoad";
import type { EngineSpectrum } from "./EngineSpectrum";
import type { PluginInstanceTelemetry } from "./PluginInstanceTelemetry";

export interface EngineTelemetry
{
  readonly frame: number;
  readonly playing: boolean;
  readonly xruns: number;
  readonly deviceOk: boolean;
  readonly callbackMicros: number;
  readonly meters: readonly number[];
  readonly rms: readonly number[];
  readonly plugins: readonly PluginInstanceTelemetry[];
  readonly load: EngineLoad | null;
  readonly trackLoad: readonly number[];
  readonly gainReduction: readonly number[];
  readonly realtime: EngineRealtime | null;
  readonly spectrum: EngineSpectrum | null;
}
