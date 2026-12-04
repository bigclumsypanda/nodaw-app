import type { AppUsagePort } from "@/Application/Ports/Interfaces/AppUsagePort";

import type { PlaybackTelemetryStore } from "../Models/PlaybackTelemetryStore";

export interface CpuMeterProps
{
  readonly telemetry: PlaybackTelemetryStore;
  readonly trackIds: () => readonly string[];
  readonly usage?: AppUsagePort;
}
