import type { NativeBridge } from "@/Application/Ports/Interfaces/NativeBridge";

import { AnalysisAdapter } from "../Adapters/AnalysisAdapter";
import { AppLifecycleAdapter } from "../Adapters/AppLifecycleAdapter";
import { AppUpdateAdapter } from "../Adapters/AppUpdateAdapter";
import { AssistantStudioAdapter } from "../Adapters/AssistantStudioAdapter";
import { ChatAttachmentFilesAdapter } from "../Adapters/ChatAttachmentFilesAdapter";
import { ClipboardAdapter } from "../Adapters/ClipboardAdapter";
import { ContentAdapter } from "../Adapters/ContentAdapter";
import { DatabaseAdapter } from "../Adapters/DatabaseAdapter";
import { EngineAdapter } from "../Adapters/EngineAdapter";
import { FileDropAdapter } from "../Adapters/FileDropAdapter";
import { GearLibraryAdapter } from "../Adapters/GearLibraryAdapter";
import { McpHttpAdapter } from "../Adapters/McpHttpAdapter";
import { McpServerHostAdapter } from "../Adapters/McpServerHostAdapter";
import { MusicAnalysisAdapter } from "../Adapters/MusicAnalysisAdapter";
import { OAuthLoopbackAdapter } from "../Adapters/OAuthLoopbackAdapter";
import { PluginHostAdapter } from "../Adapters/PluginHostAdapter";
import { PluginInstallAdapter } from "../Adapters/PluginInstallAdapter";
import { ProjectFileAdapter } from "../Adapters/ProjectFileAdapter";
import { ProjectRecoveryAdapter } from "../Adapters/ProjectRecoveryAdapter";
import { ProviderHttpAdapter } from "../Adapters/ProviderHttpAdapter";
import { RenderAheadAdapter } from "../Adapters/RenderAheadAdapter";
import { SecureStorageAdapter } from "../Adapters/SecureStorageAdapter";
import { SoundBankAdapter } from "../Adapters/SoundBankAdapter";
import { SoundEffectStoreAdapter } from "../Adapters/SoundEffectStoreAdapter";
import { SoundGenerationAdapter } from "../Adapters/SoundGenerationAdapter";
import { SystemNotificationAdapter } from "../Adapters/SystemNotificationAdapter";
import { WindowControlsAdapter } from "../Adapters/WindowControlsAdapter";
import { WorkspaceFilesAdapter } from "../Adapters/WorkspaceFilesAdapter";

export class TauriNativeBridgeFactory
{
  static create(): NativeBridge
  {
    return {
      ...AnalysisAdapter.create(),
      ...AppLifecycleAdapter.create(),
      ...AppUpdateAdapter.create(),
      ...ClipboardAdapter.create(),
      ...ChatAttachmentFilesAdapter.create(),
      ...ContentAdapter.create(),
      ...McpServerHostAdapter.create(),
      ...OAuthLoopbackAdapter.create(),
      ...ProjectFileAdapter.create(),
      ...ProjectRecoveryAdapter.create(),
      ...SystemNotificationAdapter.create(),
      ...DatabaseAdapter.create(),
      ...EngineAdapter.create(),
      ...FileDropAdapter.create(),
      ...SecureStorageAdapter.create(),
      ...SoundBankAdapter.create(),
      ...GearLibraryAdapter.create(),
      ...AssistantStudioAdapter.create(),
      ...PluginHostAdapter.create(),
      ...PluginInstallAdapter.create(),
      ...RenderAheadAdapter.create(),
      ...SoundGenerationAdapter.create(),
      ...SoundEffectStoreAdapter.create(),
      ...MusicAnalysisAdapter.create(),
      ...ProviderHttpAdapter.create(),
      ...McpHttpAdapter.create(),
      ...WindowControlsAdapter.create(),
      ...WorkspaceFilesAdapter.create(),
    };
  }
}
