import type { ScoreTrackInstrument } from "@/Application/Instruments/Interfaces/ScoreTrackInstrument";
import type { ScoreCommand } from "@/Domain/Transactions/Types/ScoreCommand";

import type { PlaybackTelemetryStore } from "../Models/PlaybackTelemetryStore";
import type { MixControlView } from "../Types/MixControlView";
import type { MixPreviewChange } from "../Types/MixPreviewChange";
import type { MixStripView } from "../Types/MixStripView";

export interface MixStripCardProps
{
  readonly track: string;
  readonly strip: MixStripView;
  readonly identity: ScoreTrackInstrument | null;
  readonly selected: boolean;
  readonly telemetry: PlaybackTelemetryStore;
  readonly meterSlot: number;
  readonly labelFor: (control: MixControlView) => string;
  readonly onApply: (commands: readonly ScoreCommand[]) => void;
  readonly onPreview?: (track: string, change: MixPreviewChange | null) => void;
  readonly onCommitControl: (track: string, control: MixControlView, value01: number) => void;
  readonly onSelectTrack?: (track: string) => void;
  readonly onOpenEffects: (track: string) => void;
}
