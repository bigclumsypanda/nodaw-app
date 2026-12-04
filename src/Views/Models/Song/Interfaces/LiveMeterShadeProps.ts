import type { PlaybackTelemetryStore } from "../Models/PlaybackTelemetryStore";
import type { PlaybackMeterSlot } from "../Types/PlaybackMeterSlot";

export interface LiveMeterShadeProps
{
  readonly telemetry: PlaybackTelemetryStore;
  readonly slot: PlaybackMeterSlot;
  readonly axis: "vertical" | "horizontal";
}
