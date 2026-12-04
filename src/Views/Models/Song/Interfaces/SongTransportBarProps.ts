import type { PlaybackAuditionState } from "@/Application/Audio/Interfaces/PlaybackAuditionState";

import type { PlaybackTelemetryStore } from "../Models/PlaybackTelemetryStore";
import type { SongExportBlock } from "../Types/SongExportBlock";
import type { SongHeaderFacts } from "../Types/SongHeaderFacts";
import type { SongHeaderPatch } from "../Types/SongHeaderPatch";
import type { SongAudioToolsView } from "./SongAudioToolsView";

export interface SongTransportBarProps
{
  readonly playing: boolean;
  readonly canPlay: boolean;
  readonly telemetry: PlaybackTelemetryStore;
  readonly header: SongHeaderFacts;
  readonly onHeaderChange: (patch: SongHeaderPatch) => void;
  readonly looping: boolean;
  readonly canLoop: boolean;
  readonly loopRangeLabel: string;
  readonly loudness: string | null;
  readonly loopExportBlock: SongExportBlock | null;
  readonly songExportBlock: SongExportBlock | null;
  readonly canPin: boolean;
  readonly audition: PlaybackAuditionState;
  readonly onAudition: (side: "a" | "b") => void;
  readonly onTogglePlay: () => void;
  readonly onStop: () => void;
  readonly onToggleLoop: () => void;
  readonly onStopLoop: () => void;
  readonly exportingSong: boolean;
  readonly onExportSongMp3: () => void;
  readonly onExportLoop: () => void;
  readonly onExportStems: () => void;
  readonly onExportMasteredStems: () => void;
  readonly onExportMidi: () => void;
  readonly onExportGame: () => void;
  readonly onExportDawproject: () => void;
  readonly onExportReaper: () => void;
  readonly onCollectProject: () => void;
  readonly onPinRender: () => void;
  readonly compact: boolean;
  readonly onToggleCompact: () => void;
  readonly audioTools?: SongAudioToolsView | null;
}
