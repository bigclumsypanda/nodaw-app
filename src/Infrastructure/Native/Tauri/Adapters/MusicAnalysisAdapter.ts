import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

import type { SongAnalysis } from "@/Application/Audio/Types/SongAnalysis";
import { NativeErrorMapper } from "@/Application/Errors/NativeErrorMapper";
import type {
  MusicAnalysisPort,
  MusicAnalysisProgress,
  MusicAnalysisStatus,
  PreparedTakeClip,
  StemPeaks,
  TakeClipRequest,
  TakeSources,
  TakeSpan,
  TakeStem,
} from "@/Application/Ports/Interfaces/MusicAnalysisPort";

import { MUSIC_ANALYSIS_PROGRESS_EVENT } from "../Config/MusicAnalysisConfig";
import { BinaryPayload } from "../Models/BinaryPayload";

export class MusicAnalysisAdapter
{
  static create(): MusicAnalysisPort
  {
    return {
      requestMusicAnalysis: (sha256: string): Promise<MusicAnalysisStatus> => MusicAnalysisAdapter.status("music_analysis.request", sha256),
      musicAnalysisStatus: (sha256: string): Promise<MusicAnalysisStatus> => MusicAnalysisAdapter.status("music_analysis.status", sha256),
      getMusicAnalysis: (sha256: string): Promise<SongAnalysis | null> => MusicAnalysisAdapter.call<SongAnalysis | null>("music_analysis.get", { request: { sha256 } }),
      cancelMusicAnalysis: (sha256: string): Promise<MusicAnalysisStatus> => MusicAnalysisAdapter.status("music_analysis.cancel", sha256),
      requestCleanVocals: (sha256: string, spans?: readonly TakeSpan[]): Promise<MusicAnalysisStatus> =>
        MusicAnalysisAdapter.call<MusicAnalysisStatus>("music_analysis.request_clean_vocals", { request: { sha256, spans: spans ?? null } }),
      cleanVocalsStatus: (sha256: string): Promise<MusicAnalysisStatus> => MusicAnalysisAdapter.status("music_analysis.clean_status", sha256),
      stemPeaks: (sha256: string, stem: TakeStem, points: number): Promise<StemPeaks> => MusicAnalysisAdapter.call<StemPeaks>("music_analysis.stem", { request: { sha256, stem, points } }),
      takePeaks: (sha256: string, points: number): Promise<StemPeaks> => MusicAnalysisAdapter.call<StemPeaks>("workspace_files.peaks", { request: { sha256, points } }),
      stemAudio: async (sha256: string, stem: Exclude<TakeStem, "vocals.clean">): Promise<Uint8Array> =>
        BinaryPayload.fromBase64((await MusicAnalysisAdapter.call<{ readonly dataBase64: string }>("music_analysis.stem_audio", { request: { sha256, stem } })).dataBase64),
      prepareTakeClip: (request: TakeClipRequest, cancelId: string): Promise<PreparedTakeClip> =>
        MusicAnalysisAdapter.call<PreparedTakeClip>("takes.prepare_clip", { request: { ...request, cancelId } }),
      cancelTakeClip: (cancelId: string): Promise<void> => MusicAnalysisAdapter.call<undefined>("takes.cancel_clip", { request: { cancelId } }),
      takeSources: (sha256: string): Promise<TakeSources> => MusicAnalysisAdapter.call<TakeSources>("takes.sources", { request: { sha256 } }),
      takeClipPeaks: (path: string, points: number): Promise<StemPeaks> => MusicAnalysisAdapter.call<StemPeaks>("takes.clip_peaks", { request: { path, points } }),
      listenForMusicAnalysisProgress: (listener: (progress: MusicAnalysisProgress) => void): Promise<() => void> =>
        listen<unknown>(MUSIC_ANALYSIS_PROGRESS_EVENT, (event) => {
          const progress = MusicAnalysisAdapter.progress(event.payload);

          if (progress !== null) {
            listener(progress);
          }
        }),
    };
  }

  private static async status(command: string, sha256: string): Promise<MusicAnalysisStatus>
  {
    return MusicAnalysisAdapter.call<MusicAnalysisStatus>(command, { request: { sha256 } });
  }

  private static async call<T>(command: string, args: Record<string, unknown>): Promise<T>
  {
    try {
      return await invoke<T>(command, args);
    } catch (error) {
      throw NativeErrorMapper.fromPayload(error);
    }
  }

  private static progress(payload: unknown): MusicAnalysisProgress | null
  {
    if (typeof payload !== "object" || payload === null) {
      return null;
    }

    const fields = payload as Record<string, unknown>;
    const { sha256, job, stage, fraction, etaSeconds } = fields;

    if (typeof sha256 !== "string" || typeof stage !== "string" || typeof fraction !== "number" || (job !== "analysis" && job !== "clean-vocals")) {
      return null;
    }

    return { sha256, job, stage, fraction, etaSeconds: typeof etaSeconds === "number" ? etaSeconds : null };
  }
}
