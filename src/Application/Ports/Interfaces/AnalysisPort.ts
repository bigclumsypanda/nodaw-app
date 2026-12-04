import type { RenderPlan } from "@/Application/Audio/Types/RenderPlan";
import type { StemMetrics } from "@/Application/Audio/Types/StemMetrics";
import type { TonalProfile } from "@/Application/Audio/Types/TonalProfile";
import type { SongTagValues } from "@/Domain/Project/Interfaces/SongTagValues";

import type { ExportProgress } from "./ExportProgress";
import type { ExportSongRequest } from "./ExportSongRequest";
import type { ExportSongResult } from "./ExportSongResult";
import type { ExportSongsRequest } from "./ExportSongsRequest";
import type { ExportSongsResult } from "./ExportSongsResult";
import type { RenderSongRequest } from "./RenderSongRequest";
import type { SongsExportProgress } from "./SongsExportProgress";

export interface StemAnalysisItem
{
  readonly key: string;
  readonly identity: string;
  readonly plan: RenderPlan;
  readonly windows: readonly StemWindow[];
}

export interface StemWindow
{
  readonly fromFrame: number;
  readonly toFrame: number;
}

export interface StemAnalysisResult
{
  readonly key: string;
  readonly metrics: StemMetrics | null;
  readonly window: StemWindow | null;
  readonly error: string | null;
  readonly cancelled?: boolean;
}

export interface ReferenceAnalysis
{
  readonly name: string;
  readonly extension: string;
  readonly sha256: string;
  readonly base64: string;
  readonly profile: TonalProfile;
}

export interface ListenAnalysisRequest
{
  readonly plan: unknown;
  readonly fromFrame: number;
  readonly toFrame: number;
  readonly preRollFrames?: number;
  readonly periodFrames?: number;
  readonly spectrogramWidth?: number;
  readonly spectrogramHeight?: number;
  readonly describe?: readonly string[];
}

export interface ListenAnalysisResult
{
  readonly method: string;
  readonly frames: number;
  readonly spectrogramPngBase64: string;
  readonly spectrogramWidth: number;
  readonly spectrogramHeight: number;
  // `[min0, max0, min1, max1, …]` per waveform column.
  readonly waveform: readonly number[];
  readonly metrics: Record<string, unknown>;
  readonly perception?: unknown;
}

export interface InternalImageRequest
{
  readonly svg: string;
  readonly width: number;
  readonly height: number;
}

export interface InternalImageResult
{
  readonly pngBase64: string;
  readonly width: number;
  readonly height: number;
}

export interface ExportLoopRequest
{
  readonly plan: unknown;
  readonly fromFrame: number;
  readonly periodFrames: number;
  readonly warmupPeriods?: number;
  readonly maxPeriods?: number;
  readonly suggestedName?: string;
  readonly format?: string;
  readonly targetLufs?: number;
  readonly credits?: string;
}

export interface ExportLoopResult
{
  readonly path: string;
  readonly format: string;
  readonly periodFrames: number;
  readonly periodsRendered: number;
  readonly steadyState: boolean;
  readonly policy: "steady-state" | "crossfade";
  readonly seamJunctionDelta: number;
  readonly seamNaturalStep: number;
  readonly seamPeriodRms: number;
  readonly seamLevel: number;
  readonly integratedLufs: number | null;
  readonly truePeakDb: number | null;
  readonly samplePeak: number;
  readonly loudnessTargetLufs: number | null;
  readonly loudnessGainDb: number | null;
  readonly loudnessCorrectionDb: number | null;
  readonly warnings: readonly string[];
  readonly bytes: number;
  readonly credits: string | null;
}

export interface ExportMidiMarker
{
  readonly name: string;
  readonly frame: number;
}

export interface ExportMidiRequest
{
  readonly plan: unknown;
  readonly markers: readonly ExportMidiMarker[];
  readonly timeSignature?: { readonly numerator: number; readonly denominator: number };
  readonly suggestedName?: string;
  readonly title?: string;
  readonly copyright?: string;
}

export interface ExportMidiResult
{
  readonly path: string;
  readonly bytes: number;
  readonly tracks: number;
  readonly markers: number;
}

export interface RenderExportRequest
{
  readonly plan: unknown;
  readonly fromFrame: number;
  readonly periodFrames: number;
  readonly format?: string;
  readonly targetLufs?: number;
  readonly credits?: string;
}

export interface RenderExportResult
{
  readonly format: string;
  readonly mimeType: string;
  readonly dataBase64: string;
  readonly bytes: number;
  readonly frames: number;
  readonly integratedLufs: number | null;
  readonly truePeakDb: number | null;
  readonly steadyState: boolean;
  readonly policy: string;
}

export interface ExportGameVersionRequest
{
  readonly name: string;
  readonly mutedTracks: readonly string[];
}

export interface ExportGameLayerRequest
{
  readonly name: string;
  readonly track: string;
}

export interface ExportGameRequest
{
  readonly plan: unknown;
  readonly fromFrame: number;
  readonly periodFrames: number;
  readonly format?: string;
  readonly targetLufs?: number;
  readonly versions?: readonly ExportGameVersionRequest[];
  readonly layers?: readonly ExportGameLayerRequest[];
  readonly tempoBpm?: number;
  readonly meterNum?: number;
  readonly meterDen?: number;
  readonly credits?: string;
}

export interface ExportGameFile
{
  readonly name: string;
  readonly kind: "version" | "base" | "layer";
  readonly path: string;
  readonly frames: number;
  readonly integratedLufs: number | null;
  readonly truePeakDb: number | null;
}

export interface ExportGameResult
{
  readonly directory: string;
  readonly manifestPath: string;
  readonly files: readonly ExportGameFile[];
  readonly warnings: readonly string[];
}

export interface CollectProjectRequest
{
  readonly projectPath: string;
  readonly songs: readonly { readonly id: string; readonly plan: unknown }[];
  readonly dirty?: boolean;
  readonly credits?: string;
}

export interface CollectedPack
{
  readonly id: string;
  readonly version: string;
  readonly hash: string | null;
  readonly license: string | null;
  readonly included: boolean;
  readonly bytes: number | null;
}

export interface CollectProjectResult
{
  readonly directory: string;
  readonly projectFile: string;
  readonly lockPath: string;
  readonly reportPath: string;
  readonly packs: readonly CollectedPack[];
  readonly frozenStems: string | null;
  readonly warnings: readonly string[];
}

export interface ExportHandoffMarker
{
  readonly name: string;
  readonly frame: number;
  readonly endFrame: number;
}

export interface ExportDawprojectRequest
{
  readonly plan: unknown;
  readonly markers: readonly ExportHandoffMarker[];
  readonly timeSignature?: { readonly numerator: number; readonly denominator: number };
  readonly title?: string;
  readonly suggestedName?: string;
  readonly credits?: string;
  readonly tags?: SongTagValues;
}

export interface ExportDawprojectResult
{
  readonly path: string;
  readonly bytes: number;
  readonly tracks: number;
  readonly audioFiles: number;
  readonly markers: number;
  readonly warnings: readonly string[];
}

export interface ExportReaperRequest
{
  readonly plan: unknown;
  readonly markers: readonly ExportHandoffMarker[];
  readonly timeSignature?: { readonly numerator: number; readonly denominator: number };
  readonly suggestedName?: string;
  readonly credits?: string;
}

export interface ExportReaperResult
{
  readonly directory: string;
  readonly projectPath: string;
  readonly stems: number;
  readonly midiFiles: number;
  readonly markers: number;
}

export interface ExportStemsRequest
{
  readonly plan: unknown;
  readonly mode?: "premaster" | "mastered";
  readonly credits?: string;
}

export interface ExportStemFile
{
  readonly kind: "track" | "bus" | "premaster" | "master";
  readonly id: string;
  readonly path: string;
  readonly frames: number;
  readonly peakDb: number | null;
}

export interface ExportStemsResult
{
  readonly directory: string;
  readonly files: readonly ExportStemFile[];
  readonly frames: number;
  readonly warnings: readonly string[];
  readonly creditsPath: string | null;
}

export interface ExportSfxVariantsRequest
{
  readonly plans: readonly unknown[];
  readonly baseName: string;
  readonly targetRmsDbfs?: number;
  readonly credits?: string;
  readonly folder?: string;
  readonly overwrite?: boolean;
  readonly format?: "wav" | "mp3";
}

export interface ExportSfxVariantFile
{
  readonly path: string;
  readonly rmsDbfs: number | null;
  readonly peakDbfs: number | null;
}

export interface ExportSfxVariantsResult
{
  readonly directory: string;
  readonly files: readonly ExportSfxVariantFile[];
}

export interface SfxMetricsRequest
{
  readonly plans: readonly unknown[];
  readonly targetRmsDbfs?: number;
}

export interface SfxMetricsEntry
{
  readonly durationMs: number | null;
  readonly rmsDbfs: number | null;
  readonly peakDbfs: number | null;
  readonly attackMs: number | null;
  readonly centroidHz: number | null;
}

export interface AnalysisPort
{
  listenAnalysis(request: ListenAnalysisRequest, signal?: AbortSignal): Promise<ListenAnalysisResult>;
  analyzeStems(stems: readonly StemAnalysisItem[], channel?: string | null): Promise<readonly StemAnalysisResult[]>;
  cancelStems(channel: string): Promise<void>;
  cachedStems(keys: readonly string[]): Promise<readonly StemAnalysisResult[]>;
  pickReference(): Promise<ReferenceAnalysis | null>;
  measureReference(base64: string): Promise<TonalProfile>;
  renderInternalImage(request: InternalImageRequest): Promise<InternalImageResult>;
  exportSong(request: ExportSongRequest): Promise<ExportSongResult | null>;
  pickExportFolder(): Promise<string | null>;
  exportSongs(request: ExportSongsRequest): Promise<ExportSongsResult>;
  cancelExportSongs(run: string): Promise<void>;
  listenForSongsExportProgress(listener: (progress: SongsExportProgress) => void): Promise<() => void>;
  listenForExportProgress(listener: (progress: ExportProgress) => void): Promise<() => void>;
  exportLoop(request: ExportLoopRequest): Promise<ExportLoopResult | null>;
  exportMidi(request: ExportMidiRequest): Promise<ExportMidiResult | null>;
  exportStems(request: ExportStemsRequest): Promise<ExportStemsResult | null>;
  exportGame(request: ExportGameRequest): Promise<ExportGameResult | null>;
  exportDawproject(request: ExportDawprojectRequest): Promise<ExportDawprojectResult | null>;
  exportReaper(request: ExportReaperRequest): Promise<ExportReaperResult | null>;
  collectProject(request: CollectProjectRequest): Promise<CollectProjectResult | null>;
  exportSfxVariants(request: ExportSfxVariantsRequest): Promise<ExportSfxVariantsResult | null>;
  sfxMetrics(request: SfxMetricsRequest): Promise<readonly SfxMetricsEntry[]>;
  renderSong(request: RenderSongRequest, signal?: AbortSignal): Promise<RenderExportResult>;
  renderExport(request: RenderExportRequest): Promise<RenderExportResult>;
}
