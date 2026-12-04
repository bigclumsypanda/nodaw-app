import { GeneratedSoundCredits } from "@/Application/Audio/Models/GeneratedSoundCredits";
import type { RenderPlan } from "@/Application/Audio/Types/RenderPlan";
import type { ContentCatalog } from "@/Application/Content/Models/ContentCatalog";
import { ContentCredits } from "@/Application/Content/Models/ContentCredits";
import type { AnalysisPort } from "@/Application/Ports/Interfaces/AnalysisPort";
import type { ExportSongsEntry } from "@/Application/Ports/Interfaces/ExportSongsRequest";
import type { ExportSongsResult } from "@/Application/Ports/Interfaces/ExportSongsResult";
import type { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import type { ProjectSong } from "@/Domain/Project/Interfaces/ProjectSong";

import type { SongsExportOptions } from "../Interfaces/SongsExportOptions";
import type { SongsExportStep } from "../Types/SongsExportStep";
import { SongFileName } from "./SongFileName";
import type { SongMixCompiler } from "./SongMixCompiler";
import type { SongTagsBuilder } from "./SongTagsBuilder";

export class SongsExporter
{
  private readonly projectFiles: ProjectFileService;
  private readonly compiler: SongMixCompiler;
  private readonly analysis: AnalysisPort;
  private readonly catalog: () => ContentCatalog;
  private readonly tags: SongTagsBuilder;
  private running: { readonly run: string; readonly controller: AbortController } | null = null;

  constructor(dependencies: {
    readonly projectFiles: ProjectFileService;
    readonly compiler: SongMixCompiler;
    readonly analysis: AnalysisPort;
    readonly catalog: () => ContentCatalog;
    readonly tags: SongTagsBuilder;
  })
  {
    this.projectFiles = dependencies.projectFiles;
    this.compiler = dependencies.compiler;
    this.analysis = dependencies.analysis;
    this.catalog = dependencies.catalog;
    this.tags = dependencies.tags;
  }

  async export(options: SongsExportOptions, onStep: (step: SongsExportStep) => void, signal?: AbortSignal): Promise<ExportSongsResult | null>
  {
    signal?.throwIfAborted();

    if (this.running !== null) {
      throw new Error("another songs export is running");
    }

    const songs = this.songs(options.songIds);

    if (songs.length === 0) {
      throw new Error("choose at least one song to export");
    }

    // Taken before the first await: a second call while the folder dialog is open is refused.
    const running = { run: crypto.randomUUID(), controller: new AbortController() };

    this.running = running;

    const cancel = (): void => void this.cancel();

    signal?.addEventListener("abort", cancel, { once: true });

    try {
      const folder = options.folder ?? await this.analysis.pickExportFolder();

      return folder === null ? null : await this.run(songs, folder, running, options, onStep);
    } finally {
      signal?.removeEventListener("abort", cancel);
      this.running = null;
    }
  }

  private async run(
    songs: readonly ProjectSong[],
    folder: string,
    running: { readonly run: string; readonly controller: AbortController },
    options: SongsExportOptions,
    onStep: (step: SongsExportStep) => void,
  ): Promise<ExportSongsResult>
  {
    const signal = running.controller.signal;
    let step: SongsExportStep | null = null;

    const stopListening = await this.analysis.listenForSongsExportProgress((progress) => {
      const song = songs[progress.index];

      step = { phase: progress.phase, index: progress.index, total: progress.total, song: song?.name ?? "" };
      onStep(step);
    });

    const stopRender = await this.analysis.listenForExportProgress((progress) => {
      if (step?.phase === "render" && progress.total > 0) {
        onStep({ ...step, fraction: Math.min(1, progress.done / progress.total) });
      }
    });

    const leases: (() => void)[] = [];

    try {
      const entries = await this.entries(songs, { signal, onStep, names: SongsExporter.names(options, this.projectFiles.get().name), leases });

      signal.throwIfAborted();

      const overwrite = options.overwrite === undefined ? {} : { overwrite: options.overwrite };

      const assistant = options.folder === undefined ? {} : { assistant: true };

      return await this.analysis.exportSongs({ run: running.run, folder, format: options.format, loudness: options.loudness, songs: entries, ...overwrite, ...assistant });
    } finally {
      leases.forEach((release) => release());
      stopListening();
      stopRender();
    }
  }

  async cancel(): Promise<void>
  {
    const running = this.running;

    if (running === null) {
      return;
    }

    running.controller.abort(new Error("the export was canceled"));
    await this.analysis.cancelExportSongs(running.run);
  }

  private songs(ids: readonly string[]): ProjectSong[]
  {
    const chosen = new Set(ids);

    return this.projectFiles.get().songs.filter((song) => chosen.has(song.id));
  }

  private async entries(
    songs: readonly ProjectSong[],
    run: { readonly signal: AbortSignal; readonly onStep: (step: SongsExportStep) => void; readonly names: (number: number, name: string) => string; readonly leases: (() => void)[] },
  ): Promise<ExportSongsEntry[]>
  {
    const entries: ExportSongsEntry[] = [];

    const order = this.projectFiles.get().songs.map((song) => song.id);

    for (const [index, song] of songs.entries()) {
      const number = order.indexOf(song.id) + 1;

      run.signal.throwIfAborted();
      run.onStep({ phase: "mix", index, total: songs.length, song: song.name });

      const compilation = await this.compiler.mixed(song, run.signal);

      run.leases.push(await this.compiler.lease(compilation.plan));

      run.signal.throwIfAborted();
      const credits = this.credits(compilation.plan);
      const tags = await this.tags.build(this.projectFiles.get(), song);

      entries.push({ number, title: song.name, tags, fileName: run.names(number, song.name), plan: compilation.plan, ...(credits === null ? {} : { credits }) });
    }

    return entries;
  }

  private static names(options: SongsExportOptions, project: string): (number: number, name: string) => string
  {
    const pattern = options.fileNamePattern;

    if (pattern === undefined) {
      return (number, name) => SongFileName.of(number, name);
    }

    return (number, name) => SongFileName.from(pattern, { number, name, project });
  }

  private credits(plan: RenderPlan): string | null
  {
    const dependencies = plan.dependencies.map((dependency) => ({ id: dependency.id, version: dependency.version, hash: dependency.hash ?? "" }));

    return ContentCredits.build(dependencies, this.catalog(), GeneratedSoundCredits.of(plan, this.projectFiles.assets.soundTexts()));
  }
}
