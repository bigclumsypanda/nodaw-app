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
import type { ProjectAgentResourcesService } from "@/Application/Projects/Interfaces/ProjectAgentResourcesService";
import type { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import type { WorkspaceFileReader } from "@/Application/Projects/Workspace/Models/WorkspaceFileReader";
import type { WorkspaceFileService } from "@/Application/Projects/Workspace/Models/WorkspaceFileService";
import type { SongTagsBuilder } from "@/Application/Songs/Models/SongTagsBuilder";
import type { SoundEffectLibrary } from "@/Application/SoundEffects/Models/SoundEffectLibrary";

import type { AgentInquiries } from "../Models/AgentInquiries";
import type { AgentProjectResources } from "./AgentProjectResources";
import type { ProjectFileActions } from "./ProjectFileActions";

export interface MusicToolSetDependencies
{
  readonly projectFiles: ProjectFileService;
  readonly analysis?: AnalysisPort;
  readonly content?: () => ContentLookup;
  readonly contentOffers?: ContentOfferChannel;
  readonly stems?: StemMeasurementStore;
  readonly preparedTracks?: PreparedTrackLookup;
  readonly studio?: StudioReadiness;
  readonly soundGeneration?: SoundGenerationPort;
  readonly soundEffects?: SoundEffectLibrary;
  readonly plugins?: PluginToolServices;
  readonly workspaceFiles?: WorkspaceFileReader;
  readonly takeClips?: TakeClipPreparer;
  readonly gear?: GearServices;
  readonly assistantFiles?: AssistantFileServices;
  readonly trackLoad?: () => ReadonlyMap<string, number>;
  readonly songTags?: SongTagsBuilder;
  readonly projectFileActions?: ProjectFileActions;
  readonly instructions?: Pick<ProjectAgentResourcesService, "loadInstructions" | "saveInstructions">;
  readonly resources?: AgentProjectResources | null;
  readonly fileStore?: Pick<WorkspaceFileService, "add" | "addNamed">;
  readonly inquiries?: AgentInquiries;
}
