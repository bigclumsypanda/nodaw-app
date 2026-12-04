import type { CleanVocalRegion } from "@/Application/Audio/Types/CleanVocalRegion";
import type { SongAnalysis } from "@/Application/Audio/Types/SongAnalysis";

export type MusicAnalysisStatus =
  | { readonly state: "idle" }
  | { readonly state: "queued" }
  | { readonly state: "running"; readonly stage: string; readonly fraction: number }
  | { readonly state: "ready" }
  | { readonly state: "failed"; readonly message: string }
  | { readonly state: "unavailable"; readonly message: string };

export type MusicAnalysisJob = "analysis" | "clean-vocals";

export interface MusicAnalysisProgress
{
  readonly sha256: string;
  readonly job: MusicAnalysisJob;
  readonly stage: string;
  readonly fraction: number;
  readonly etaSeconds: number | null;
}

export interface StemPeaks
{
  readonly seconds: number;
  readonly peaks: readonly number[];
}

export type TakeStem = "drums" | "bass" | "other" | "vocals" | "vocals.clean";

export interface TakeSpan
{
  readonly start: number;
  readonly end: number;
}

export interface TakeClipRequest
{
  readonly sha256: string;
  readonly file: string;
  readonly sourceSha256: string;
  readonly fileStartSeconds: number;
  readonly sourceBeats: readonly number[];
  readonly targetBeats: readonly number[];
  readonly semitones: number;
  readonly keepFormants: boolean;
  readonly reverse?: true;
}

export interface TakeSources
{
  readonly stems: readonly { readonly name: string; readonly sha256: string }[];
  readonly clean: readonly CleanVocalRegion[];
}

export interface PreparedTakeClip
{
  readonly path: string;
  readonly frames: number;
  readonly elapsedMs: number;
}

export interface MusicAnalysisPort
{
  requestMusicAnalysis(sha256: string): Promise<MusicAnalysisStatus>;
  musicAnalysisStatus(sha256: string): Promise<MusicAnalysisStatus>;
  getMusicAnalysis(sha256: string): Promise<SongAnalysis | null>;
  cancelMusicAnalysis(sha256: string): Promise<MusicAnalysisStatus>;
  requestCleanVocals(sha256: string, spans?: readonly TakeSpan[]): Promise<MusicAnalysisStatus>;
  cleanVocalsStatus(sha256: string): Promise<MusicAnalysisStatus>;
  stemPeaks(sha256: string, stem: TakeStem, points: number): Promise<StemPeaks>;
  takePeaks(sha256: string, points: number): Promise<StemPeaks>;
  stemAudio(sha256: string, stem: Exclude<TakeStem, "vocals.clean">): Promise<Uint8Array>;
  listenForMusicAnalysisProgress(listener: (progress: MusicAnalysisProgress) => void): Promise<() => void>;
  prepareTakeClip(request: TakeClipRequest, cancelId: string): Promise<PreparedTakeClip>;
  cancelTakeClip(cancelId: string): Promise<void>;
  takeSources(sha256: string): Promise<TakeSources>;
  takeClipPeaks(path: string, points: number): Promise<StemPeaks>;
}
