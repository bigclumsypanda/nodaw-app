import type { TakeClipJobs } from "@/Application/Audio/Interfaces/TakeClipJobs";
import type { TakeClipPreparer } from "@/Application/Audio/Interfaces/TakeClipPreparer";
import type { TakeClipTake } from "@/Application/Audio/Interfaces/TakeClipTake";
import { TakeClipScore } from "@/Application/Audio/Models/TakeClipScore";
import type { MusicAnalysisPort, PreparedTakeClip } from "@/Application/Ports/Interfaces/MusicAnalysisPort";
import type { ScoreDiagnostic } from "@/Domain/Music/Score/Types/ScoreAst";
import type { ProjectFile } from "@/Domain/Project/Interfaces/ProjectFile";
import { WorkspaceFiles } from "@/Domain/Project/Models/WorkspaceFiles";

import type { ProjectFileService } from "../../ProjectFiles/Models/ProjectFileService";
import type { ProjectTakeStemRequest } from "../../ProjectFiles/Types/ProjectAssetsRequest";
import { TAKE_KEPT_READS, TAKE_READ_ATTEMPTS } from "../Config/TakeClipStoreConfig";
import type { TakeClipRead } from "../Types/TakeClipRead";
import type { TakeAnalyses } from "./TakeAnalyses";
import type { TakeCardReader } from "./TakeCardReader";
import { TakeCleanRequests } from "./TakeCleanRequests";
import { TakeClipAssets } from "./TakeClipAssets";
import { TakeClipPreparations } from "./TakeClipPreparations";
import { TakeWaveforms } from "./TakeWaveforms";

export class TakeClipStore implements TakeClipPreparer
{
  readonly waveforms: TakeWaveforms;
  private readonly files: ProjectFileService;
  private readonly takes: TakeAnalyses;
  private readonly cards: Pick<TakeCardReader, "metadataOf">;
  private readonly port: Pick<MusicAnalysisPort, "takeSources">;
  private readonly read = new Map<string, TakeClipRead>();
  private readonly loading = new Map<string, Promise<boolean>>();
  private readonly wanted = new Set<string>();
  private readonly preparations: TakeClipPreparations;
  private readonly clean: TakeCleanRequests;
  private readonly listeners = new Set<() => void>();
  private stamp: string | null = null;

  constructor(input: {
    readonly files: ProjectFileService;
    readonly takes: TakeAnalyses;
    readonly cards: Pick<TakeCardReader, "metadataOf">;
    readonly port: Pick<MusicAnalysisPort, "prepareTakeClip" | "cancelTakeClip" | "takeSources" | "stemPeaks" | "takeClipPeaks">;
  })
  {
    this.files = input.files;
    this.takes = input.takes;
    this.cards = input.cards;
    this.port = input.port;
    this.clean = new TakeCleanRequests(input.takes);
    this.preparations = new TakeClipPreparations(input.port, (stamp, sha256) => this.holds(stamp, sha256), () => this.emit());
    this.waveforms = new TakeWaveforms(input.port);
  }

  start(): () => void
  {
    const stopTakes = this.takes.subscribe(() => this.refresh());

    const stopFiles = this.files.subscribe(() => {
      this.follow();
      this.refresh();
    });

    this.follow();

    return () => {
      stopTakes();
      stopFiles();
      this.reset();
      this.stamp = null;
    };
  }

  take(fileId: string): TakeClipTake | null
  {
    const file = this.files.current()?.files.find((candidate) => candidate.id === fileId && WorkspaceFiles.isAudio(candidate));
    const held = file === undefined ? undefined : this.read.get(file.sha256);

    return file === undefined ? null : {
      sha256: file.sha256,
      name: file.name,
      analysis: held?.analysis ?? null,
      analysed: held === undefined && this.takes.state(file.sha256).status.state === "ready",
      metadata: held?.metadata ?? null,
      stems: held?.stems ?? {},
      clean: held?.clean ?? [],
    };
  }

  prepared(key: string): PreparedTakeClip | undefined
  {
    return this.preparations.prepared(key);
  }

  failure(key: string): string | undefined
  {
    return this.preparations.failure(key);
  }

  async prepare(jobs: TakeClipJobs, options: { readonly waitForClean?: boolean; readonly signal?: AbortSignal } = {}): Promise<boolean>
  {
    const { signal } = options;

    TakeClipStore.stopped(signal);

    for (const sha256 of jobs.analyses) {
      this.wanted.add(sha256);
    }

    void this.clean.ask(jobs.clean);
    const results = await Promise.all([...jobs.analyses.map((sha256) => this.load(sha256)), ...jobs.clips.map(({ key, request }) => this.preparations.prepare(key, request, this.stamp, signal))]);

    if (options.waitForClean !== true || jobs.clean.length === 0) {
      return results.some(Boolean);
    }

    const settled = await this.clean.settled(jobs.clean, signal);

    return (await Promise.all(settled.map((sha256) => this.load(sha256)))).some(Boolean) || results.some(Boolean);
  }

  retryUnavailable(): void
  {
    if (this.clean.retry()) {
      this.emit();
    }
  }

  subscribe(listener: () => void): () => void
  {
    this.listeners.add(listener);

    return () => this.listeners.delete(listener);
  }

  stemFiles(project: ProjectFile = this.files.get()): Promise<ProjectTakeStemRequest[]>
  {
    return TakeClipAssets.requests(project, this.takes, this.cards, this.port);
  }

  problems(text: string): ScoreDiagnostic[]
  {
    return TakeClipScore.problems(text, (fileId) => this.take(fileId));
  }

  private load(sha256: string): Promise<boolean>
  {
    const running = this.loading.get(sha256);
    const revision = this.takes.revision(sha256);

    if (running !== undefined) {
      return running;
    }

    if (this.read.get(sha256)?.revision === revision || this.takes.state(sha256).status.state !== "ready") {
      return Promise.resolve(false);
    }

    const stamp = this.stamp;

    const done = (async (): Promise<boolean> => {
      let analysis = await this.takes.analysis(sha256);

      for (let attempt = 1; analysis === null && attempt < TAKE_READ_ATTEMPTS && this.takes.state(sha256).status.state === "ready"; attempt += 1) {
        analysis = await this.takes.analysis(sha256);
      }

      const file = this.files.current()?.files.find((candidate) => candidate.sha256 === sha256);
      const sources = analysis === null ? null : await this.port.takeSources(sha256);
      const metadata = file === undefined ? null : await this.cards.metadataOf(file);

      if (analysis === null || sources === null || !this.holds(stamp, sha256)) {
        return false;
      }

      this.read.delete(sha256);
      this.read.set(sha256, { analysis, metadata, revision, stems: Object.fromEntries(sources.stems.map((stem) => [stem.name, stem.sha256])), clean: sources.clean });
      TakeClipPreparations.bound(this.read, TAKE_KEPT_READS);
      this.emit();

      return true;
    })()
      .catch((error: unknown) => {
        console.warn("[nodaw] take analysis could not be read", error);

        return false;
      })
      .finally(() => {
        if (this.loading.get(sha256) === done) {
          this.loading.delete(sha256);
        }
      });

    this.loading.set(sha256, done);

    return done;
  }

  private refresh(): void
  {
    for (const sha256 of new Set([...this.read.keys(), ...this.wanted])) {
      if (this.read.get(sha256)?.revision !== this.takes.revision(sha256)) {
        void this.load(sha256);
      }
    }
  }

  private follow(): void
  {
    const project = this.files.current();
    const stamp = project === null ? null : `${project.id}#${this.files.assets.epoch}`;

    if (stamp !== this.stamp) {
      this.stamp = stamp;
      this.reset();

      return;
    }

    const audio = new Set((project?.files ?? []).filter((file) => WorkspaceFiles.isAudio(file)).map((file) => file.sha256));

    for (const sha256 of [...this.read.keys(), ...this.wanted].filter((hash) => !audio.has(hash))) {
      this.read.delete(sha256);
      this.wanted.delete(sha256);
    }

    this.preparations.keep(audio);
  }

  private reset(): void
  {
    this.preparations.reset();
    this.read.clear();
    this.loading.clear();
    this.wanted.clear();
    this.clean.clear();
    this.waveforms.clear();
  }

  private holds(stamp: string | null, sha256: string): boolean
  {
    return stamp !== null && stamp === this.stamp && this.files.current()?.files.some((file) => file.sha256 === sha256 && WorkspaceFiles.isAudio(file)) === true;
  }

  private emit(): void
  {
    for (const listener of this.listeners) {
      listener();
    }
  }

  private static stopped(signal?: AbortSignal): void
  {
    if (signal?.aborted === true) {
      throw signal.reason instanceof Error ? signal.reason : new Error("stopped");
    }
  }
}
