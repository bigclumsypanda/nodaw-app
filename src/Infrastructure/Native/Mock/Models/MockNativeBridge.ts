import { SecurityError } from "@/Application/Errors/SecurityError";
import { RENDER_ENGINE_COMPATIBILITY_KEY } from "@/Application/Ports/Config/RenderEngineCompatibilityKey";
import type { AppHealth } from "@/Application/Ports/Interfaces/AppHealth";
import type { AppMetadata } from "@/Application/Ports/Interfaces/AppMetadata";
import type { ClipboardImage } from "@/Application/Ports/Interfaces/ClipboardImage";
import type { ContentIndex } from "@/Application/Ports/Interfaces/ContentIndex";
import type { ContentPackSummary } from "@/Application/Ports/Interfaces/ContentPort";
import type { ContentProgress } from "@/Application/Ports/Interfaces/ContentProgress";
import type { DocumentFingerprint } from "@/Application/Ports/Interfaces/DocumentFingerprint";
import type { ExternalOpenEvent } from "@/Application/Ports/Interfaces/ExternalOpenEvent";
import type { NativeBridge } from "@/Application/Ports/Interfaces/NativeBridge";
import type { OpenedProjectRecovery } from "@/Application/Ports/Interfaces/OpenedProjectRecovery";
import type { PickedPath } from "@/Application/Ports/Interfaces/PickedPath";
import type { ProviderHttpResponse } from "@/Application/Ports/Interfaces/ProviderHttpResponse";
import type { SystemNotification } from "@/Application/Ports/Interfaces/SystemNotification";
import type { WindowState } from "@/Application/Ports/Interfaces/WindowState";
import type { AppUpdateCheck } from "@/Application/Ports/Types/AppUpdateCheck";
import type { ExternalOpenListener } from "@/Application/Ports/Types/ExternalOpenListener";
import type { FileDropListener } from "@/Application/Ports/Types/FileDropListener";
import type { McpServerHostListener } from "@/Application/Ports/Types/McpServerHostListener";
import type { McpServerHostReply } from "@/Application/Ports/Types/McpServerHostReply";
import type { McpServerStatus } from "@/Application/Ports/Types/McpServerStatus";
import type { PathScope } from "@/Application/Security/Interfaces/PathScope";
import type { ProviderDestinationPolicy } from "@/Application/Security/Interfaces/ProviderDestinationPolicy";
import type { ProjectFile } from "@/Domain/Project/Interfaces/ProjectFile";

import { DEFAULT_HEALTH, DEFAULT_METADATA } from "../Config/MockBridgeConfig";
import type { MockDatabaseEngine } from "../Interfaces/MockDatabaseEngine";
import type { MockNativeBridgeOptions } from "../Interfaces/MockNativeBridgeOptions";
import type { MockNativeBridgeTestHooks } from "../Interfaces/MockNativeBridgeTestHooks";
import type { MockProviderConfig } from "../Interfaces/MockProviderConfig";
import type { MockSaveFailure } from "../Interfaces/MockSaveFailure";
import type { MockScopes } from "../Interfaces/MockScopes";
import { analysisMockMethods } from "../Mixins/AnalysisMixins";
import { appLifecycleMockMethods } from "../Mixins/AppLifecycleMixins";
import { appUpdateMockMethods } from "../Mixins/AppUpdateMixins";
import { assistantStudioMockMethods } from "../Mixins/AssistantStudioMixins";
import { clipboardMockMethods } from "../Mixins/ClipboardMixins";
import { contentMockMethods } from "../Mixins/ContentMixins";
import { databaseMockMethods } from "../Mixins/DatabaseMixins";
import { engineMockMethods } from "../Mixins/EngineMixins";
import { fileMockMethods } from "../Mixins/FileMixins";
import { gearLibraryMockMethods } from "../Mixins/GearLibraryMixins";
import { mcpHttpMockMethods } from "../Mixins/McpHttpMixins";
import { mcpServerHostMockMethods } from "../Mixins/McpServerHostMixins";
import { musicAnalysisMockMethods } from "../Mixins/MusicAnalysisMixins";
import { oauthLoopbackMockMethods } from "../Mixins/OAuthLoopbackMixins";
import { pluginHostMockMethods } from "../Mixins/PluginHostMixins";
import { pluginInstallMockMethods } from "../Mixins/PluginInstallMixins";
import { projectFileMockMethods } from "../Mixins/ProjectFileMixins";
import { projectRecoveryMockMethods } from "../Mixins/ProjectRecoveryMixins";
import { providerHttpMockMethods } from "../Mixins/ProviderHttpMixins";
import { renderAheadMockMethods } from "../Mixins/RenderAheadMixins";
import { secureStorageMockMethods } from "../Mixins/SecureStorageMixins";
import { soundBankMockMethods } from "../Mixins/SoundBankMixins";
import { soundEffectStoreMockMethods } from "../Mixins/SoundEffectStoreMixins";
import { soundGenerationMockMethods } from "../Mixins/SoundGenerationMixins";
import { systemNotificationMockMethods } from "../Mixins/SystemNotificationMixins";
import { windowControlsMockMethods } from "../Mixins/WindowControlsMixins";
import { workspaceFileMockMethods } from "../Mixins/WorkspaceFileMixins";
import type { WebAudioEngineSession } from "./WebAudioEngineSession";

// eslint-disable-next-line @typescript-eslint/no-unsafe-declaration-merging -- deliberate TS mixin pattern (see the `export interface MockNativeBridge` merge below): the class owns state/construction, the merged interface declares the type surface the prototype mixins install at module load, verified by the full test suite exercising every NativeBridge method through this class.
export class MockNativeBridge
{
  readonly engineCompatibilityKey = RENDER_ENGINE_COMPATIBILITY_KEY;
  failWith: Error | undefined;

  readonly calls: string[] = [];

  readonly windowMaximizedListeners = new Set<(maximized: boolean) => void>();

  readonly windowFullscreenListeners = new Set<(fullscreen: boolean) => void>();

  readonly windowFocusedListeners = new Set<(focused: boolean) => void>();

  windowFullscreen = false;

  windowFocused = true;

  windowMaximizable = false;

  windowResizable = true;

  nextOpenPick: PickedPath | null = null;

  nextSavePick: PickedPath | null = null;

  nextDiagnosticsPick: PickedPath | null = null;

  nextClipboardImage: ClipboardImage | null = null;
  nextClipboardText: string | null = null;

  readonly mockContentPacks: ContentPackSummary[] = [];

  readonly mockSoundEffectSamples = new Map<string, string>();

  mockContentRoot = "/mock/content";
  pendingContentIndex: string | null;

  nextContentSource: string | null = null;

  mockContentIndex: ContentIndex = { format: { id: "nodaw/content-index", version: 1 }, packs: [] };

  readonly contentProgressListeners = new Set<(progress: ContentProgress) => void>();

  nextSystemNotificationPermission = true;
  lastSystemNotification: SystemNotification | null = null;

  nextAppUpdateCheck: AppUpdateCheck | null = null;
  appUpdateInstalled = false;

  exportedDiagnostics: string | null = null;

  nextProjectPick: { readonly path: string } | null = null;

  projectFiles: Record<string, ProjectFile> = {};

  projectFingerprints: Record<string, DocumentFingerprint> = {};

  projectFileCounter = 0;

  nextSaveFailure: MockSaveFailure | null = null;

  readonly metadata: AppMetadata;
  readonly health: AppHealth;
  files: Record<string, string>;
  binaryFiles: Record<string, Uint8Array> = {};
  readonly scopes: MockScopes;
  readonly provider: {
    readonly response: ProviderHttpResponse;
    readonly policy: ProviderDestinationPolicy;
    readonly fetch?: MockProviderConfig["fetch"];
  };

  readonly userSelectedFiles: Set<string> = new Set();
  readonly providerCredentials = new Map<string, string>();
  readonly providerCredentialRevisions = new Map<string, number>();
  windowState: WindowState = { width: 960, height: 680, maximized: false };
  database: MockDatabaseEngine | null = null;
  readonly projectRecoveryStore = new Map<string, OpenedProjectRecovery>();
  readonly fileDropListeners = new Set<FileDropListener>();
  readonly externalOpenListeners = new Set<ExternalOpenListener>();
  readonly pendingExternalOpenEvents: ExternalOpenEvent[];
  readonly mockSymlinks = new Set<string>();
  readonly workspaceFiles = new Map<string, Uint8Array>();
  readonly openedExternalUrls: string[] = [];
  nextOAuthCallbackUrl: string | null = null;
  mcpServerStatus: McpServerStatus = { state: "stopped" };
  mcpServerInstructions: string | null = null;
  enginePlan: unknown = null;
  enginePlaying = false;
  enginePosition = 0;
  engineLoop: { readonly start: number; readonly end: number } | null = null;
  engineBufferFrames = 256;
  engineDeviceId: string | null = null;
  engineGeneration = 0;
  engineSession: WebAudioEngineSession | null = null;
  readonly projectSamples = new Map<string, Uint8Array>();
  engineAudioError: string | null = null;
  engineXruns = 0;
  readonly engineTelemetryListeners = new Set<(telemetry: import("@/Application/Ports/Interfaces/EngineTelemetry").EngineTelemetry) => void>();
  engineTicker: ReturnType<typeof setInterval> | null = null;
  readonly mcpServerListeners = new Set<McpServerHostListener>();
  readonly mcpServerReplies = new Map<string, McpServerHostReply>();

  constructor(options: MockNativeBridgeOptions = {})
  {
    this.metadata = options.metadata ?? DEFAULT_METADATA;
    this.health = options.health ?? DEFAULT_HEALTH;
    this.files = { ...(options.files ?? {}) };
    this.scopes = options.scopes ?? {};

    this.provider = {
      response: options.provider?.response ?? { status: 200, headers: {}, body: "{}" },
      policy: options.provider?.policy ?? {
        allowedOrigins: ["https://api.openai.com"],
        allowLocalInference: true,
      },
      fetch: options.provider?.fetch,
    };

    this.nextOpenPick = options.nextOpenPick ?? null;
    this.nextSavePick = options.nextSavePick ?? null;
    this.nextDiagnosticsPick = options.nextDiagnosticsPick ?? null;
    this.pendingContentIndex = options.contentIndexUrl ?? null;
    this.pendingExternalOpenEvents = [...(options.initialExternalOpenEvents ?? [])];
  }

  effectiveScopes(): PathScope[]
  {
    const scopes: PathScope[] = [];

    for (const root of this.userSelectedFiles) {
      scopes.push({ kind: "userSelectedFile", root });
    }

    for (const root of this.scopes.projectRoots ?? []) {
      scopes.push({ kind: "projectRoot", root });
    }

    if (this.scopes.appDataDir !== undefined) {
      scopes.push({ kind: "appData", root: this.scopes.appDataDir });
    }

    if (this.scopes.appCacheDir !== undefined) {
      scopes.push({ kind: "appCache", root: this.scopes.appCacheDir });
    }

    return scopes;
  }

  async ensureMockDatabase(): Promise<MockDatabaseEngine>
  {
    if (this.database === null) {
      await this.load();
    }

    const database = this.database;

    if (database === null) {
      throw SecurityError.nativeUnavailable("mock SQLite engine failed to open; run load() first");
    }

    return database;
  }
}

// eslint-disable-next-line @typescript-eslint/no-unsafe-declaration-merging -- see the class declaration above.
export interface MockNativeBridge extends NativeBridge, MockNativeBridgeTestHooks
{}

Object.assign(
  MockNativeBridge.prototype,
  fileMockMethods,
  analysisMockMethods,
  soundBankMockMethods,
  gearLibraryMockMethods,
  assistantStudioMockMethods,
  pluginHostMockMethods,
  pluginInstallMockMethods,
  renderAheadMockMethods,
  soundGenerationMockMethods,
  soundEffectStoreMockMethods,
  musicAnalysisMockMethods,
  appLifecycleMockMethods,
  appUpdateMockMethods,
  clipboardMockMethods,
  contentMockMethods,
  mcpHttpMockMethods,
  mcpServerHostMockMethods,
  projectFileMockMethods,
  projectRecoveryMockMethods,
  systemNotificationMockMethods,
  databaseMockMethods,
  engineMockMethods,
  secureStorageMockMethods,
  providerHttpMockMethods,
  oauthLoopbackMockMethods,
  windowControlsMockMethods,
  workspaceFileMockMethods,
);

type MockBridgeMixinMethods =
  & typeof fileMockMethods
  & typeof appLifecycleMockMethods
  & typeof appUpdateMockMethods
  & typeof clipboardMockMethods
  & typeof contentMockMethods
  & typeof mcpHttpMockMethods
  & typeof mcpServerHostMockMethods
  & typeof projectFileMockMethods
  & typeof projectRecoveryMockMethods
  & typeof systemNotificationMockMethods
  & typeof analysisMockMethods
  & typeof soundBankMockMethods
  & typeof gearLibraryMockMethods
  & typeof assistantStudioMockMethods
  & typeof pluginHostMockMethods
  & typeof pluginInstallMockMethods
  & typeof renderAheadMockMethods
  & typeof soundGenerationMockMethods
  & typeof soundEffectStoreMockMethods
  & typeof musicAnalysisMockMethods
  & typeof databaseMockMethods
  & typeof engineMockMethods
  & typeof secureStorageMockMethods
  & typeof providerHttpMockMethods
  & typeof oauthLoopbackMockMethods
  & typeof windowControlsMockMethods
  & typeof workspaceFileMockMethods;

type NativeBridgeMethodName = {
  [K in keyof NativeBridge]-?: NativeBridge[K] extends (...args: never[]) => unknown ? K : never;
}[keyof NativeBridge];

type MissingMockBridgeMethods = Exclude<NativeBridgeMethodName, keyof MockBridgeMixinMethods>;
type AssertMockBridgeComplete = MissingMockBridgeMethods extends never ? true
  : MissingMockBridgeMethods;
const mockBridgeCompleteness: AssertMockBridgeComplete = true;
void mockBridgeCompleteness;
