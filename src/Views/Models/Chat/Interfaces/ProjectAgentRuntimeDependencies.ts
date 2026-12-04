import type { AgentProjectResources } from "@/Application/Agents/Interfaces/AgentProjectResources";
import type { MusicToolSetDependencies } from "@/Application/Agents/Interfaces/MusicToolSetDependencies";
import type { PiAgentTool } from "@/Application/Agents/Pi/Types/PiAgentTool";
import type { AssistantFileServices } from "@/Application/AssistantFiles/Interfaces/AssistantFileServices";
import type { PreparedTrackLookup } from "@/Application/Audio/Interfaces/PreparedTrackLookup";
import type { TakeClipPreparer } from "@/Application/Audio/Interfaces/TakeClipPreparer";
import type { StemMeasurementStore } from "@/Application/Audio/Models/StemMeasurementStore";
import type { StudioReadiness } from "@/Application/Audio/Models/StudioReadiness";
import type { ContentLookup } from "@/Application/Content/Interfaces/ContentLookup";
import type { ContentOfferChannel } from "@/Application/Content/Models/ContentOfferChannel";
import type { GearServices } from "@/Application/Gear/Interfaces/GearServices";
import type { PluginToolServices } from "@/Application/Plugins/Interfaces/PluginToolServices";
import type { AnalysisPort } from "@/Application/Ports/Interfaces/AnalysisPort";
import type { SoundGenerationPort } from "@/Application/Ports/Interfaces/SoundGenerationPort";
import type { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import type { WorkspaceFileReader } from "@/Application/Projects/Workspace/Models/WorkspaceFileReader";
import type { SongTagsBuilder } from "@/Application/Songs/Models/SongTagsBuilder";
import type { SoundEffectLibrary } from "@/Application/SoundEffects/Models/SoundEffectLibrary";
import type { ProjectFile } from "@/Domain/Project/Interfaces/ProjectFile";

export interface ProjectAgentRuntimeDependencies
{
  readonly getProject: () => ProjectFile | null;
  readonly projectFiles: ProjectFileService;
  readonly analysis?: AnalysisPort;
  readonly content?: () => ContentLookup;
  readonly contentOffers?: ContentOfferChannel;
  readonly stems?: StemMeasurementStore;
  readonly preparedTracks?: PreparedTrackLookup;
  readonly studio?: StudioReadiness;
  readonly soundGeneration?: SoundGenerationPort;
  readonly plugins?: PluginToolServices;
  readonly gear?: GearServices;
  readonly soundEffects?: SoundEffectLibrary;
  readonly assistantFiles?: AssistantFileServices;
  readonly workspaceFiles?: WorkspaceFileReader;
  readonly takeClips?: TakeClipPreparer;
  readonly trackLoad?: () => ReadonlyMap<string, number>;
  readonly songTags?: SongTagsBuilder;
  readonly getProjectAgentResources?: (projectId: string) => Promise<AgentProjectResources | null>;
  readonly projectFileActions?: MusicToolSetDependencies["projectFileActions"];
  readonly instructions?: MusicToolSetDependencies["instructions"];
  readonly getProjectMcpTools?: (projectId: string) => readonly PiAgentTool[];
}
