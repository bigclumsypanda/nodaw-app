import { describe, expect, it } from "vitest";

import { StemMeasurementStore } from "@/Application/Audio/Models/StemMeasurementStore";
import { ContentCatalog } from "@/Application/Content/Models/ContentCatalog";
import type { StemAnalysisItem, StemAnalysisResult } from "@/Application/Ports/Interfaces/AnalysisPort";
import type { ExportSongsRequest } from "@/Application/Ports/Interfaces/ExportSongsRequest";
import type { ExportSongsResult } from "@/Application/Ports/Interfaces/ExportSongsResult";
import type { SongsExportProgress } from "@/Application/Ports/Interfaces/SongsExportProgress";
import { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import { SongFileName } from "@/Application/Songs/Models/SongFileName";
import { SongMixCompiler } from "@/Application/Songs/Models/SongMixCompiler";
import { SongsExporter } from "@/Application/Songs/Models/SongsExporter";
import { SongTagsBuilder } from "@/Application/Songs/Models/SongTagsBuilder";
import type { SongsExportStep } from "@/Application/Songs/Types/SongsExportStep";
import { FakeAnalysisPort } from "@test/Fakes/FakeAnalysisPort";
import { InMemoryProjectFilePort } from "@test/Fakes/InMemoryProjectFilePort";
import { InMemoryProjectRecoveryPort } from "@test/Fakes/InMemoryProjectRecoveryPort";

const SCORE = 'song tempo=120 key=C:major meter=4/4 seed=1 gen=1\nform A:1\ntrack keys sound=synth/e-piano role=keys\nkeys A notes "c4:1/2 e4:1/2"\n';

class SongsAnalysis extends FakeAnalysisPort
{
  folder: string | null = "/music";
  readonly requests: ExportSongsRequest[] = [];
  readonly cancelledRuns: string[] = [];
  measuring = false;
  private listener: ((progress: SongsExportProgress) => void) | null = null;

  override pickExportFolder(): Promise<string | null>
  {
    return Promise.resolve(this.folder);
  }

  override listenForSongsExportProgress(listener: (progress: SongsExportProgress) => void): Promise<() => void>
  {
    this.listener = listener;

    return Promise.resolve(() => {
      this.listener = null;
    });
  }

  override exportSongs(request: ExportSongsRequest): Promise<ExportSongsResult>
  {
    this.requests.push(request);
    request.songs.forEach((_, index) => this.listener?.({ index, total: request.songs.length, phase: "done" }));

    return Promise.resolve({ folder: request.folder, files: [], referenceLufs: -10, warnings: [] });
  }

  override cancelExportSongs(run: string): Promise<void>
  {
    this.cancelledRuns.push(run);

    return Promise.resolve();
  }

  override analyzeStems(stems: readonly StemAnalysisItem[]): Promise<readonly StemAnalysisResult[]>
  {
    return this.measuring ? new Promise(() => undefined) : super.analyzeStems(stems);
  }
}

function setup(stems = false)
{
  const files = new ProjectFileService(new InMemoryProjectFilePort(), new InMemoryProjectRecoveryPort());

  files.createProject("Night Album");
  files.songs.rename(files.activeSong().id, "Intro: Dawn");
  files.update({ ...files.get(), songs: files.get().songs.map((song) => ({ ...song, score: SCORE })) }, "seed", "test");
  files.songs.create("Second / Song", SCORE);

  const analysis = new SongsAnalysis();
  const compiler = new SongMixCompiler({ projectFiles: files, content: () => ContentCatalog.EMPTY, plugins: null, stems: stems ? new StemMeasurementStore(analysis) : null, takes: null });
  const tags = new SongTagsBuilder(() => Promise.resolve({ credits: { artist: "Ada Veter", copyright: "© {year} {artist}" } }));
  const exporter = new SongsExporter({ projectFiles: files, compiler, analysis, catalog: () => ContentCatalog.EMPTY, tags });

  return { files, analysis, exporter };
}

describe("SongsExporter", () => {
  it("picks the folder once and sends every chosen song mixed, numbered and named, in project order", async () => {
    const { files, analysis, exporter } = setup();
    const steps: SongsExportStep[] = [];
    const ids = files.get().songs.map((song) => song.id).reverse();
    const result = await exporter.export({ songIds: ids, format: "flac", loudness: "match" }, (step) => steps.push(step));
    const request = analysis.requests[0];

    expect(result?.referenceLufs).toBe(-10);
    const year = String(new Date().getFullYear());

    expect(request).toMatchObject({ folder: "/music", format: "flac", loudness: "match" });

    expect(request?.songs[1]?.tags).toEqual({
      title: "Second / Song",
      artist: "Ada Veter",
      albumArtist: "Ada Veter",
      album: "Night Album",
      copyright: `© ${year} Ada Veter`,
      date: year,
      track: 2,
      trackTotal: 2,
      bpm: 120,
      key: "C",
    });

    expect(request?.assistant).toBeUndefined();

    expect(request?.songs.map((song) => [song.number, song.title, song.fileName])).toEqual([
      [1, "Intro: Dawn", "01 Intro- Dawn"],
      [2, "Second / Song", "02 Second - Song"],
    ]);

    expect(request?.songs[0]?.plan.tracks.length).toBeGreaterThan(0);
    expect(steps.map((step) => `${step.phase}:${step.song}`)).toEqual(["mix:Intro: Dawn", "mix:Second / Song", "done:Intro: Dawn", "done:Second / Song"]);
  });

  it("numbers a song exported alone by its place in the project", async () => {
    const { files, analysis, exporter } = setup();
    const second = files.get().songs[1];

    await exporter.export({ songIds: [second?.id ?? ""], format: "mp3", loudness: "own" }, () => undefined);

    expect(analysis.requests[0]?.songs.map((song) => [song.number, song.fileName])).toEqual([[2, "02 Second - Song"]]);
  });

  it("does nothing when the folder pick is canceled or no song is chosen", async () => {
    const { files, analysis, exporter } = setup();
    const ids = files.get().songs.map((song) => song.id);

    analysis.folder = null;
    expect(await exporter.export({ songIds: ids, format: "mp3", loudness: "own" }, () => undefined)).toBeNull();
    expect(analysis.requests).toEqual([]);

    await exporter.cancel();
    expect(analysis.cancelledRuns).toEqual([]);
    await expect(exporter.export({ songIds: [], format: "mp3", loudness: "own" }, () => undefined)).rejects.toThrow("at least one song");
  });

  it("refuses a second export while the first one's folder dialog is open", async () => {
    const { files, analysis, exporter } = setup();
    const ids = files.get().songs.map((song) => song.id);
    let pick: (folder: string | null) => void = () => undefined;

    analysis.pickExportFolder = () => new Promise((resolve) => (pick = resolve));

    const first = exporter.export({ songIds: ids, format: "mp3", loudness: "own" }, () => undefined);

    await expect(exporter.export({ songIds: ids, format: "mp3", loudness: "own" }, () => undefined)).rejects.toThrow("another songs export");
    pick("/music");
    await first;
    expect(analysis.requests).toHaveLength(1);
  });

  it("stops a song still waiting for its stems and never hands the export over", async () => {
    const { files, analysis, exporter } = setup(true);
    const only = files.get().songs[0]?.id ?? "";
    let mixing: () => void = () => undefined;

    const started = new Promise<void>((resolve) => {
      mixing = resolve;
    });

    analysis.measuring = true;

    const running = exporter.export({ songIds: [only], format: "wav", loudness: "match" }, (step) => step.phase === "mix" && mixing());

    await started;
    await exporter.cancel();

    await expect(running).rejects.toThrow("canceled");
    expect(analysis.requests).toEqual([]);
    expect(analysis.cancelledRuns).toHaveLength(1);

    const caller = new AbortController();
    const second = exporter.export({ songIds: [only], format: "wav", loudness: "match" }, (step) => step.phase === "mix" && caller.abort(), caller.signal);

    await expect(second).rejects.toThrow("canceled");
    expect(analysis.cancelledRuns).toHaveLength(2);
  });

  it("exports into the assistant's folder without a dialog, named by its pattern and never replacing unless told", async () => {
    const { files, analysis, exporter } = setup();

    analysis.folder = null;

    const ids = files.get().songs.map((song) => song.id);

    await exporter.export({ songIds: ids, format: "mp3", loudness: "own", folder: "/granted/album", overwrite: false, fileNamePattern: "{project} - {n}. {song}" }, () => undefined);

    expect(analysis.requests[0]).toMatchObject({ folder: "/granted/album", overwrite: false, assistant: true });
    expect(analysis.requests[0]?.songs.map((song) => song.fileName)).toEqual(["Night Album - 1. Intro- Dawn", "Night Album - 2. Second - Song"]);
  });

  it("holds each song's prepared stems from its compile until the native export read them", async () => {
    const { files, analysis } = setup();
    const events: string[] = [];

    const prepared = {
      mode: "auto" as const,
      live: () => false,
      find: () => null,
      lease: () => {
        events.push("lease");

        return Promise.resolve(() => void events.push("release"));
      },
    };

    const compiler = new SongMixCompiler({ projectFiles: files, content: () => ContentCatalog.EMPTY, plugins: null, stems: null, takes: null, prepared });
    const tags = new SongTagsBuilder(() => Promise.resolve({ credits: { artist: "Ada Veter", copyright: "© {year} {artist}" } }));
    const exporter = new SongsExporter({ projectFiles: files, compiler, analysis, catalog: () => ContentCatalog.EMPTY, tags });
    const exportSongs = analysis.exportSongs.bind(analysis);

    analysis.exportSongs = (request) => {
      events.push("export");

      return exportSongs(request);
    };

    await exporter.export({ songIds: files.get().songs.map((song) => song.id), format: "mp3", loudness: "own" }, () => undefined);
    expect(events).toEqual(["lease", "lease", "export", "release", "release"]);
  });

  it("names files safely on every file system", () => {
    expect(SongFileName.of(3, '  What? "Now" <live>  ')).toBe("03 What- -Now- -live-");
    expect(SongFileName.of(12, "...")).toBe("12 Song");
    expect(SongFileName.from("{nn} ../{song}", { number: 4, name: "Coda", project: "P" })).toBe("04 ..-Coda");
    expect(SongFileName.distinguishes("{project}")).toBe(false);
  });
});
