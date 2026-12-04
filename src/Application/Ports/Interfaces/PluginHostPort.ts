import type { RenderPlan } from "@/Application/Audio/Types/RenderPlan";

import type { CapturedPluginSound } from "./CapturedPluginSound";
import type { LivePluginCapture } from "./LivePluginCapture";
import type { LivePluginSnapshot } from "./LivePluginSnapshot";
import type { PluginHostEvent } from "./PluginHostEvent";
import type { PluginKeyswitch } from "./PluginKeyswitch";
import type { PluginScanReport } from "./PluginScanReport";
import type { PluginSettleSetting } from "./PluginSettleSetting";
import type { PluginEffectDescriptors, PluginMacroProbe, PluginMacroProbeResult, PluginSoundDescriptors, PluginSoundSource } from "./PluginSoundMeasure";
import type { SfizzLibrarySounds } from "./SfizzLibrarySounds";

export interface PluginCaptureRequest
{
  readonly pluginId: string;
  readonly file: string;
  readonly stateRef?: string | null;
  readonly origin?: { readonly file?: string | null; readonly key?: string | null } | null;
  readonly params?: Readonly<Record<string, number>>;
  readonly texts?: Readonly<Record<string, string>>;
}

export interface FrozenTrackResult
{
  readonly path: string;
  readonly hash: string;
  readonly frames: number;
}

export interface PluginHostPort
{
  registerPluginStates(states: readonly { readonly sha256: string; readonly base64: string }[], replace: boolean): Promise<void>;
  capturePluginSound(request: PluginCaptureRequest): Promise<CapturedPluginSound>;
  freezeTrack(plan: RenderPlan, trackId: string, prepared?: string | null): Promise<FrozenTrackResult>;
  pluginScanReports(): Promise<readonly PluginScanReport[]>;
  pluginLocations(): Promise<readonly { readonly path: string; readonly exists: boolean }[]>;
  pickPluginFolder(): Promise<string | null>;
  pluginFolders(): Promise<readonly string[]>;
  grantAssistantPluginFolder(path: string): Promise<string>;
  removePluginFolder(path: string): Promise<void>;
  retryBlockedPlugin(path: string): Promise<void>;
  openPluginEditor(node: string, title: string): Promise<boolean>;
  closePluginEditor(node: string): Promise<void>;
  capturePluginLive(node: string, closing?: boolean): Promise<LivePluginCapture>;
  snapshotPluginLive(node: string): Promise<LivePluginSnapshot>;
  reloadPlugin(pluginId: string): Promise<void>;
  setPluginSettle(settings: Readonly<Record<string, PluginSettleSetting>>): Promise<void>;
  pluginKeyswitches(sound: PluginCaptureRequest, node: string | null): Promise<readonly PluginKeyswitch[]>;
  keepLibraryState(sha256: string): Promise<void>;
  loadLibraryState(sha256: string): Promise<string>;
  pruneLibraryStates(keep: readonly string[]): Promise<void>;
  pickSfzLibrary(kind: "folder" | "file"): Promise<string | null>;
  addSfzLibrary(source: string, origin: "picked" | "assistant"): Promise<SfizzLibrarySounds>;
  listenForPluginEvents(listener: (event: PluginHostEvent) => void): Promise<() => void>;
  describePluginSound(source: PluginSoundSource, job: number): Promise<PluginSoundDescriptors>;
  describePluginEffect(source: PluginSoundSource, job: number): Promise<PluginEffectDescriptors>;
  cancelPluginMeasure(job: number): Promise<void>;
  pluginMacroAudibility(source: PluginSoundSource, probes: readonly PluginMacroProbe[]): Promise<readonly PluginMacroProbeResult[]>;
}
