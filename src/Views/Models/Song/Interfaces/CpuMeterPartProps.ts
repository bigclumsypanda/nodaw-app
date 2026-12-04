import type { PlaybackTelemetryStore } from "../Models/PlaybackTelemetryStore";
import type { AppCpuView } from "./AppCpuView";

export interface CpuMeterPartProps
{
  readonly telemetry: PlaybackTelemetryStore;
  readonly app: AppCpuView;
}
