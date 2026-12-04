import type { SongAnalysis } from "@/Application/Audio/Types/SongAnalysis";
import type { MusicAnalysisPort, MusicAnalysisProgress, MusicAnalysisStatus, TakeSpan } from "@/Application/Ports/Interfaces/MusicAnalysisPort";
import { WorkspaceFiles } from "@/Domain/Project/Models/WorkspaceFiles";

import type { ProjectFileService } from "../../ProjectFiles/Models/ProjectFileService";
import type { TakeAnalysisState } from "../Interfaces/TakeAnalysisState";
import type { TakeStamp } from "../Types/TakeStamp";
import { TakeAnalysisStates } from "./TakeAnalysisStates";

export class TakeAnalyses
{
  private readonly files: ProjectFileService;
  private readonly port: MusicAnalysisPort;
  private readonly held = new TakeAnalysisStates();
  private readonly requested = new Set<string>();
  private stamp: TakeStamp | null = null;

  constructor(files: ProjectFileService, port: MusicAnalysisPort)
  {
    this.files = files;
    this.port = port;
  }

  start(): () => void
  {
    let stopListening: (() => void) | null = null;
    let stopped = false;

    this.port.listenForMusicAnalysisProgress((progress) => this.onProgress(progress)).then((stop) => {
      if (stopped) {
        stop();

        return;
      }

      stopListening = stop;
    }, (error: unknown) => console.warn("[nodaw] music analysis progress is not available", error));

    const stopFiles = this.files.subscribe(() => this.follow());

    this.follow();

    return () => {
      stopped = true;
      stopFiles();
      stopListening?.();
    };
  }

  state(sha256: string): TakeAnalysisState
  {
    return this.held.state(sha256);
  }

  cleanState(sha256: string): TakeAnalysisState
  {
    return this.held.cleanState(sha256);
  }

  revision(sha256: string): number
  {
    return this.held.revision(sha256);
  }

  async requestCleanVocals(sha256: string, spans?: readonly TakeSpan[]): Promise<void>
  {
    const stamp = this.stamp;
    const status = await this.port.requestCleanVocals(sha256, spans);

    if (stamp === this.stamp) {
      this.setClean(sha256, status, null);
    }
  }

  subscribe(listener: () => void): () => void
  {
    return this.held.subscribe(listener);
  }

  async analysis(sha256: string): Promise<SongAnalysis | null>
  {
    const cached = this.held.cached(sha256);

    if (cached !== undefined) {
      return cached;
    }

    const stamp = this.stamp;
    const revision = this.revision(sha256);
    const analysis = await this.port.getMusicAnalysis(sha256);

    if (stamp !== this.stamp || !this.isOpen(sha256)) {
      return null;
    }

    if (analysis !== null) {
      this.held.keep(sha256, analysis, revision);
    }

    return analysis;
  }

  retryUnavailable(): void
  {
    for (const sha256 of this.held.unavailable()) {
      this.retry(sha256).catch((error: unknown) => console.warn("[nodaw] music analysis request failed", error));
    }
  }

  async retry(sha256: string): Promise<void>
  {
    const stamp = this.stamp;
    const status = await this.port.requestMusicAnalysis(sha256);

    if (stamp === this.stamp) {
      this.set(sha256, status, null);
    }
  }

  async cancel(sha256: string): Promise<void>
  {
    this.set(sha256, await this.port.cancelMusicAnalysis(sha256), null);
    this.setClean(sha256, await this.port.cleanVocalsStatus(sha256), null);
  }

  async settled(sha256: string, signal?: AbortSignal): Promise<TakeAnalysisState>
  {
    if (this.state(sha256).status.state === "idle") {
      await this.retry(sha256);
    }

    return this.held.settled(sha256, signal);
  }

  private follow(): void
  {
    const project = this.files.current();
    const stamp = project === null ? null : { projectId: project.id, epoch: this.files.assets.epoch };

    const changed = stamp?.projectId !== this.stamp?.projectId || stamp?.epoch !== this.stamp?.epoch;

    if (changed) {
      for (const sha256 of this.requested) {
        this.release(sha256);
      }

      this.stamp = stamp;
    }

    const open = new Set((project?.files ?? []).filter((file) => WorkspaceFiles.isAudio(file)).map((file) => file.sha256));

    for (const sha256 of [...this.requested].filter((hash) => !open.has(hash))) {
      this.release(sha256);
    }

    for (const sha256 of open) {
      if (this.requested.has(sha256)) {
        continue;
      }

      this.requested.add(sha256);

      this.retry(sha256).catch((error: unknown) => {
        this.requested.delete(sha256);
        console.warn("[nodaw] music analysis request failed", error);
      });
    }

    this.held.emit();
  }

  private release(sha256: string): void
  {
    this.requested.delete(sha256);
    this.held.forget(sha256);

    this.port.cancelMusicAnalysis(sha256).catch((error: unknown) => console.warn("[nodaw] music analysis cancel failed", error));
  }

  private onProgress(progress: MusicAnalysisProgress): void
  {
    if (!this.isOpen(progress.sha256)) {
      return;
    }

    const clean = progress.job === "clean-vocals";

    if (progress.stage === "ready" && this.stamp !== null) {
      this.files.derivedChanged(this.stamp);
    }

    if (progress.stage === "failed") {
      const stamp = this.stamp;
      const status = clean ? this.port.cleanVocalsStatus(progress.sha256) : this.port.musicAnalysisStatus(progress.sha256);

      status.then((value) => {
        if (stamp === this.stamp) {
          return clean ? this.setClean(progress.sha256, value, null) : this.set(progress.sha256, value, null);
        }
      }, (error: unknown) => console.warn("[nodaw] music analysis status failed", error));

      return;
    }

    if (clean) {
      this.setClean(progress.sha256, TakeAnalysisStates.statusOf(progress), progress.etaSeconds);

      return;
    }

    this.set(progress.sha256, TakeAnalysisStates.statusOf(progress), progress.etaSeconds);
  }

  private setClean(sha256: string, status: MusicAnalysisStatus, etaSeconds: number | null): void
  {
    if (this.isOpen(sha256)) {
      const interrupted = this.held.setClean(sha256, status, etaSeconds);

      if (interrupted && this.stamp !== null) {
        this.files.derivedChanged(this.stamp);
      }
    }
  }

  private set(sha256: string, status: MusicAnalysisStatus, etaSeconds: number | null): void
  {
    if (this.isOpen(sha256)) {
      this.held.set(sha256, status, etaSeconds);
    }
  }

  private isOpen(sha256: string): boolean
  {
    return this.files.current()?.files.some((file) => file.sha256 === sha256 && WorkspaceFiles.isAudio(file)) === true;
  }
}
