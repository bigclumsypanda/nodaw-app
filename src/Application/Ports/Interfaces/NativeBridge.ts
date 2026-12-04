import type { AppHealth } from "@/Application/Ports/Interfaces/AppHealth";
import type { AppMetadata } from "@/Application/Ports/Interfaces/AppMetadata";
import type { AppUpdatePort } from "@/Application/Ports/Interfaces/AppUpdatePort";
import type { AppUsagePort } from "@/Application/Ports/Interfaces/AppUsagePort";
import type { AssistantStudioPort } from "@/Application/Ports/Interfaces/AssistantStudioPort";
import type { ChatAttachmentFileData } from "@/Application/Ports/Interfaces/ChatAttachmentFileData";
import type { ClipboardPort } from "@/Application/Ports/Interfaces/ClipboardPort";
import type { ContentPort } from "@/Application/Ports/Interfaces/ContentPort";
import type { DatabasePort } from "@/Application/Ports/Interfaces/DatabasePort";
import type { EnginePort } from "@/Application/Ports/Interfaces/EnginePort";
import type { GearLibraryPort } from "@/Application/Ports/Interfaces/GearLibraryPort";
import type { McpHttpPort } from "@/Application/Ports/Interfaces/McpHttpPort";
import type { McpServerHostPort } from "@/Application/Ports/Interfaces/McpServerHostPort";
import type { MusicAnalysisPort } from "@/Application/Ports/Interfaces/MusicAnalysisPort";
import type { OAuthLoopbackPort } from "@/Application/Ports/Interfaces/OAuthLoopbackPort";
import type { PickedPath } from "@/Application/Ports/Interfaces/PickedPath";
import type { PluginHostPort } from "@/Application/Ports/Interfaces/PluginHostPort";
import type { PluginInstallPort } from "@/Application/Ports/Interfaces/PluginInstallPort";
import type { ProjectFilePort } from "@/Application/Ports/Interfaces/ProjectFilePort";
import type { ProjectRecoveryPort } from "@/Application/Ports/Interfaces/ProjectRecoveryPort";
import type { ProviderCredentialStorePort } from "@/Application/Ports/Interfaces/ProviderCredentialStorePort";
import type { ProviderHttpPort } from "@/Application/Ports/Interfaces/ProviderHttpPort";
import type { RenderAheadPort } from "@/Application/Ports/Interfaces/RenderAheadPort";
import type { SoundBankPort } from "@/Application/Ports/Interfaces/SoundBankPort";
import type { SoundEffectStorePort } from "@/Application/Ports/Interfaces/SoundEffectStorePort";
import type { SoundGenerationPort } from "@/Application/Ports/Interfaces/SoundGenerationPort";
import type { SystemNotificationPort } from "@/Application/Ports/Interfaces/SystemNotificationPort";
import type { WindowControlsPort } from "@/Application/Ports/Interfaces/WindowControlsPort";
import type { WorkspaceFilePort } from "@/Application/Ports/Interfaces/WorkspaceFilePort";
import type { ExternalOpenListener } from "@/Application/Ports/Types/ExternalOpenListener";
import type { FileDropListener } from "@/Application/Ports/Types/FileDropListener";
import type { AnalysisPort } from "./AnalysisPort";

export interface NativeBridge
  extends
    AnalysisPort,
    AppUsagePort,
    AppUpdatePort,
    AssistantStudioPort,
    ClipboardPort,
    ContentPort,
    DatabasePort,
    EnginePort,
    McpHttpPort,
    McpServerHostPort,
    MusicAnalysisPort,
    OAuthLoopbackPort,
    PluginHostPort,
    PluginInstallPort,
    ProjectFilePort,
    ProjectRecoveryPort,
    RenderAheadPort,
    SoundBankPort,
    SoundEffectStorePort,
    GearLibraryPort,
    SoundGenerationPort,
    SystemNotificationPort,
    ProviderHttpPort,
    ProviderCredentialStorePort,
    WindowControlsPort,
    WorkspaceFilePort
{
  getAppMetadata(): Promise<AppMetadata>;
  getAppHealth(): Promise<AppHealth>;
  exportDiagnostics(content: string, suggestedName?: string): Promise<PickedPath | null>;
  pickChatAttachments?(): Promise<readonly ChatAttachmentFileData[] | null>;
  listenForFileDrops?(listener: FileDropListener): Promise<() => void>;
  listenForExternalOpens?(listener: ExternalOpenListener): Promise<() => void>;
  listenForCloseRequested?(handler: () => Promise<void>): Promise<() => void>;
}
