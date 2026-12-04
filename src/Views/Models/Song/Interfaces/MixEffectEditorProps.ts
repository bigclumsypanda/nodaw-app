import type { FxSlotDef } from "@/Domain/Music/Score/Types/ScoreAst";

import type { PlaybackTelemetryStore } from "../Models/PlaybackTelemetryStore";

export interface MixEffectEditorProps
{
  readonly track: string;
  readonly slot: FxSlotDef;
  readonly index: number;
  readonly telemetry: PlaybackTelemetryStore;
  readonly meterSlot: number;
  readonly disabled: boolean;
  readonly onChange: (patch: Partial<FxSlotDef>) => void;
}
