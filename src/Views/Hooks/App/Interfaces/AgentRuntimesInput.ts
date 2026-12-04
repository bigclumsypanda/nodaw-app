import type { AssistantFileServices } from "@/Application/AssistantFiles/Interfaces/AssistantFileServices";
import type { TakeClipPreparer } from "@/Application/Audio/Interfaces/TakeClipPreparer";
import type { PlaybackSession } from "@/Application/Audio/Models/PlaybackSession";
import type { StemMeasurementStore } from "@/Application/Audio/Models/StemMeasurementStore";
import type { ContentLookup } from "@/Application/Content/Interfaces/ContentLookup";
import type { ContentOfferChannel } from "@/Application/Content/Models/ContentOfferChannel";
import type { GearServices } from "@/Application/Gear/Interfaces/GearServices";
import type { HomeService } from "@/Application/Home/Interfaces/HomeService";
import type { McpServices } from "@/Application/Mcp/Interfaces/McpServices";
import type { PluginToolServices } from "@/Application/Plugins/Interfaces/PluginToolServices";
import type { NativeBridge } from "@/Application/Ports/Interfaces/NativeBridge";
import type { ProjectAgentResourcesService } from "@/Application/Projects/Interfaces/ProjectAgentResourcesService";
import type { WorkspaceFileReader } from "@/Application/Projects/Workspace/Models/WorkspaceFileReader";
import type { WorkspaceFileService } from "@/Application/Projects/Workspace/Models/WorkspaceFileService";
import type { PiAppRuntime } from "@/Application/Providers/Pi/Interfaces/PiAppRuntime";
import type { SoundEffectLibrary } from "@/Application/SoundEffects/Models/SoundEffectLibrary";

export interface AgentRuntimesInput
{
  readonly bridge: NativeBridge;
  readonly piRuntime: PiAppRuntime;
  readonly homeService: HomeService;
  readonly mcpServices: McpServices;
  readonly agentResources: ProjectAgentResourcesService;
  readonly content?: () => ContentLookup;
  readonly contentOffers?: ContentOfferChannel;
  readonly stems?: StemMeasurementStore;
  readonly playback?: Pick<PlaybackSession, "renderAhead" | "readiness">;
  readonly plugins?: PluginToolServices;
  readonly gear?: GearServices;
  readonly soundEffects?: SoundEffectLibrary;
  readonly assistantFiles?: AssistantFileServices;
  readonly workspaceFiles?: WorkspaceFileReader;
  readonly fileStore?: Pick<WorkspaceFileService, "add" | "addNamed">;
  readonly takeClips?: TakeClipPreparer;
  readonly trackLoad?: () => ReadonlyMap<string, number>;
}
