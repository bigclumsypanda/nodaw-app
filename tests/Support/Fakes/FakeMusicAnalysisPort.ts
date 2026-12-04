import type { SongAnalysis } from "@/Application/Audio/Types/SongAnalysis";
import type {
  MusicAnalysisPort,
  MusicAnalysisProgress,
  MusicAnalysisStatus,
  PreparedTakeClip,
  StemPeaks,
  TakeClipRequest,
  TakeSources,
  TakeSpan,
} from "@/Application/Ports/Interfaces/MusicAnalysisPort";

export class FakeMusicAnalysisPort implements MusicAnalysisPort
{
  readonly requested: string[] = [];
  readonly cancelled: string[] = [];
  requestStatus: MusicAnalysisStatus = { state: "queued" };
  status: MusicAnalysisStatus = { state: "failed", message: "decoder broke" };
  readonly analyses = new Map<string, SongAnalysis>();
  emit: (progress: MusicAnalysisProgress) => void = () => undefined;

  requestMusicAnalysis(sha256: string): Promise<MusicAnalysisStatus>
  {
    this.requested.push(sha256);

    return Promise.resolve(this.requestStatus);
  }

  musicAnalysisStatus(): Promise<MusicAnalysisStatus>
  {
    return Promise.resolve(this.status);
  }

  getMusicAnalysis(sha256: string): Promise<SongAnalysis | null>
  {
    return Promise.resolve(this.analyses.get(sha256) ?? null);
  }

  cancelMusicAnalysis(sha256: string): Promise<MusicAnalysisStatus>
  {
    this.cancelled.push(sha256);

    return Promise.resolve({ state: "idle" });
  }

  readonly prepared: TakeClipRequest[] = [];
  readonly cleanRequests: { readonly sha256: string; readonly spans: readonly TakeSpan[] }[] = [];

  requestCleanVocals(sha256: string, spans?: readonly TakeSpan[]): Promise<MusicAnalysisStatus>
  {
    this.cleanRequests.push({ sha256, spans: spans ?? [] });

    return Promise.resolve({ state: "queued" });
  }

  cleanVocalsStatus(): Promise<MusicAnalysisStatus>
  {
    return Promise.resolve({ state: "idle" });
  }

  stemPeaks(): Promise<StemPeaks>
  {
    return Promise.reject(new Error("no stems"));
  }

  takePeaks(): Promise<never>
  {
    return Promise.reject(new Error("no peaks"));
  }

  stemAudio(): Promise<never>
  {
    return Promise.reject(new Error("no stems"));
  }

  prepareTakeClip(request: TakeClipRequest): Promise<PreparedTakeClip>
  {
    this.prepared.push(request);

    const seconds = request.targetBeats[request.targetBeats.length - 1] ?? 0;

    return Promise.resolve({ path: `@takes/${this.prepared.length}.wav`, frames: Math.round(seconds * 48_000), elapsedMs: 1 });
  }

  readonly sources = new Map<string, TakeSources>();
  readonly cancelledClips: string[] = [];

  cancelTakeClip(cancelId: string): Promise<void>
  {
    this.cancelledClips.push(cancelId);

    return Promise.resolve();
  }

  takeSources(sha256: string): Promise<TakeSources>
  {
    const all = { stems: ["drums", "bass", "other", "vocals"].map((name) => ({ name, sha256: `${name}-${sha256}`.slice(0, 64) })), clean: this.analyses.get(sha256)?.stems.vocalsClean ?? [] };

    return Promise.resolve(this.sources.get(sha256) ?? all);
  }

  takeClipPeaks(): Promise<StemPeaks>
  {
    return Promise.resolve({ seconds: 1, peaks: [0.5, 0.25] });
  }

  listenForMusicAnalysisProgress(listener: (progress: MusicAnalysisProgress) => void): Promise<() => void>
  {
    this.emit = listener;

    return Promise.resolve(() => undefined);
  }
}
