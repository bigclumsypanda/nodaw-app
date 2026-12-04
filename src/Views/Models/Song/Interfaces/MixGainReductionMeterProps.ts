import type { PlaybackTelemetryStore } from "../Models/PlaybackTelemetryStore";

export interface MixGainReductionMeterProps
{
  readonly telemetry: PlaybackTelemetryStore;
  readonly meterSlot: number;
}
