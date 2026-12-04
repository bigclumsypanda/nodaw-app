import type { FxSlotDef } from "@/Domain/Music/Score/Types/ScoreAst";
import type { ScoreCommand } from "@/Domain/Transactions/Types/ScoreCommand";

import type { PlaybackTelemetryStore } from "../Models/PlaybackTelemetryStore";

export interface MixEffectsPanelProps
{
  readonly target: string;
  readonly label: string;
  readonly role: string | null;
  readonly slots: readonly FxSlotDef[];
  readonly picked: number;
  readonly telemetry: PlaybackTelemetryStore;
  // The track's index in plan order (meters, gain reduction, spectrum); -1 on a bus or the master.
  readonly meterSlot: number;
  readonly note?: string | null;
  readonly onPick: (slot: number) => void;
  readonly onApply: (commands: readonly ScoreCommand[]) => void;
}
