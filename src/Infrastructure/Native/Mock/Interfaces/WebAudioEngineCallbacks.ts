import type { EngineTelemetry } from "@/Application/Ports/Interfaces/EngineTelemetry";

export interface WebAudioEngineCallbacks
{
  readonly onTelemetry: (telemetry: EngineTelemetry) => void;
  readonly onError: (message: string) => void;
  readonly projectSample?: (name: string) => Uint8Array | undefined;
}
