import type { EngineLoad } from "@/Application/Ports/Interfaces/EngineLoad";
import type { EngineRealtime } from "@/Application/Ports/Types/EngineRealtime";

export interface EngineLoadView
{
  readonly load: EngineLoad | null;
  readonly trackLoad: readonly number[];
  readonly realtime: EngineRealtime | null;
}
