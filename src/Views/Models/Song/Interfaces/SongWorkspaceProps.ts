import type { Dispatch, ReactNode, SetStateAction } from "react";

import type { PlaybackSession } from "@/Application/Audio/Models/PlaybackSession";
import type { RenderPlan } from "@/Application/Audio/Types/RenderPlan";
import type { AnalysisPort } from "@/Application/Ports/Interfaces/AnalysisPort";
import type { AppUsagePort } from "@/Application/Ports/Interfaces/AppUsagePort";
import type { EnginePort } from "@/Application/Ports/Interfaces/EnginePort";
import type { SoundBankPort } from "@/Application/Ports/Interfaces/SoundBankPort";
import type { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import type { ProjectSong } from "@/Domain/Project/Interfaces/ProjectSong";

import type { PlaybackTelemetryStore } from "../Models/PlaybackTelemetryStore";
import type { SongSelection } from "../Types/SongSelection";
import type { PluginTrackActions } from "./PluginTrackActions";

export interface SongWorkspaceProps
{
  readonly engine: EnginePort;
  readonly session: PlaybackSession;
  readonly telemetry: PlaybackTelemetryStore;
  readonly projectId: string;
  readonly songId: string;
  readonly exportName: string;
  readonly compileSong: (song: ProjectSong) => RenderPlan | null;
  readonly score: string;
  readonly revision: number;
  readonly projectFiles: ProjectFileService;
  readonly memory?: AppUsagePort;
  readonly analysis?: AnalysisPort;
  readonly soundBanks?: SoundBankPort;
  readonly pluginTracks?: PluginTrackActions;
  readonly selection: SongSelection;
  readonly onSelectionChange: Dispatch<SetStateAction<SongSelection>>;
  readonly fileDropping?: boolean;
  readonly onQuickAsk?: (message: string) => void;
  readonly pendingPlay: string | null;
  readonly onPendingPlayStarted: () => void;
  readonly renderWorkArea: (songView: ReactNode) => ReactNode;
}
