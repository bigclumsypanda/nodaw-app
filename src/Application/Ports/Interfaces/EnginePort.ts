import type { PlaybackQuality } from "@/Application/Audio/Interfaces/PlaybackQuality";
import type { PlanDiff } from "@/Application/Audio/Types/PlanDiff";
import type { RenderPlan } from "@/Application/Audio/Types/RenderPlan";
import type { AudioDeviceInfo } from "@/Application/Ports/Interfaces/AudioDeviceInfo";
import type { EnginePreviewNote } from "@/Application/Ports/Interfaces/EnginePreviewNote";
import type { EngineSpectrumTap } from "@/Application/Ports/Interfaces/EngineSpectrumTap";
import type { EngineStatus } from "@/Application/Ports/Interfaces/EngineStatus";
import type { EngineTelemetry } from "@/Application/Ports/Interfaces/EngineTelemetry";
import type { ProjectSampleAsset } from "@/Application/Ports/Interfaces/ProjectSampleAsset";
import type { RefusedProjectSample } from "@/Application/Ports/Interfaces/RefusedProjectSample";

export interface EnginePort
{
  playbackLoadPlan(plan: RenderPlan): Promise<void>;
  playbackApplyDiff(diff: PlanDiff): Promise<void>;
  playbackApplyDiffs(diffs: readonly PlanDiff[]): Promise<void>;
  playbackPlay(): Promise<void>;
  playbackPause(): Promise<void>;
  playbackStop(): Promise<void>;
  playbackSeek(frame: number): Promise<void>;
  playbackPreviewNote(note: EnginePreviewNote): Promise<void>;
  playbackSetLoop(range: { readonly start: number; readonly end: number } | null): Promise<void>;
  playbackSetBuffer(frames: number): Promise<void>;
  playbackSetQuality(quality: PlaybackQuality): Promise<void>;
  playbackSetSpectrumTap(tap: EngineSpectrumTap | null): Promise<void>;
  playbackListDevices(): Promise<readonly AudioDeviceInfo[]>;
  playbackSetDevice(deviceId: string | null): Promise<void>;
  playbackStatus(): Promise<EngineStatus>;
  registerProjectSamples(samples: readonly ProjectSampleAsset[]): Promise<readonly RefusedProjectSample[]>;
  releaseProjectSamples(names: readonly string[]): Promise<void>;
  listenForEngineTelemetry(listener: (telemetry: EngineTelemetry) => void): Promise<() => void>;
}
