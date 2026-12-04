import { describe, expect, it } from "vitest";

import type { NoDawBoundTool } from "@/Application/Agents/Interfaces/NoDawBoundTool";
import { AgentToolSetFactory } from "@/Application/Agents/Tools/AgentToolSetFactory";
import type { AnalysisPort, RenderExportRequest, RenderExportResult } from "@/Application/Ports/Interfaces/AnalysisPort";
import type { RenderSongRequest } from "@/Application/Ports/Interfaces/RenderSongRequest";
import { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import { InMemoryProjectFilePort } from "@test/Fakes/InMemoryProjectFilePort";
import { InMemoryProjectRecoveryPort } from "@test/Fakes/InMemoryProjectRecoveryPort";
import { EXAMPLE_SCORE } from "@test/ScoreFixtures";
import { SongScores } from "@test/SongScores";

function fixture(): ProjectFileService
{
  const service = new ProjectFileService(new InMemoryProjectFilePort(), new InMemoryProjectRecoveryPort());

  service.createProject("Export");
  service.update(SongScores.with(service, EXAMPLE_SCORE), "seed", "test");

  return service;
}

function tool(service: ProjectFileService, analysis?: AnalysisPort): NoDawBoundTool
{
  const found = AgentToolSetFactory.createForMcp({ projectFiles: service, ...(analysis === undefined ? {} : { analysis }) }).find((entry) => entry.name === "export");

  if (found === undefined) {
    throw new Error("missing export tool");
  }

  return found;
}

function renderPort(seen: RenderExportRequest[], overrides: Partial<RenderExportResult> = {}): AnalysisPort
{
  return {
    listenAnalysis: () => Promise.reject(new Error("unused")),
    analyzeStems: () => Promise.reject(new Error("no stem analysis")),
    cancelStems: () => Promise.resolve(),
    cachedStems: () => Promise.resolve([]),
    pickReference: () => Promise.resolve(null),
    measureReference: () => Promise.reject(new Error("no reference")),
    renderInternalImage: () => Promise.reject(new Error("unused")),
    exportSong: () => Promise.resolve(null),
    renderSong: () => Promise.reject(new Error("rendering is not available here")),
    pickExportFolder: () => Promise.resolve(null),
    exportSongs: () => Promise.reject(new Error("songs export is not available here")),
    cancelExportSongs: () => Promise.resolve(),
    listenForSongsExportProgress: () => Promise.resolve(() => undefined),
    listenForExportProgress: () => Promise.resolve(() => undefined),
    exportLoop: () => Promise.resolve(null),
    exportStems: () => Promise.resolve(null),
    exportMidi: () => Promise.resolve(null),
    exportSfxVariants: () => Promise.resolve(null),
    sfxMetrics: () => Promise.resolve([]),
    exportGame: () => Promise.resolve(null),
    collectProject: () => Promise.resolve(null),
    exportDawproject: () => Promise.resolve(null),
    exportReaper: () => Promise.resolve(null),
    renderExport: (request: RenderExportRequest): Promise<RenderExportResult> => {
      seen.push(request);

      return Promise.resolve({
        format: "ogg",
        mimeType: "audio/ogg",
        dataBase64: "T2dnUw==",
        bytes: 4_096,
        frames: 48_000,
        integratedLufs: -14.1,
        truePeakDb: -1.3,
        steadyState: true,
        policy: "steady-state",
        ...overrides,
      });
    },
  };
}

describe("export tool", () => {
  it("renders the requested section and returns the audio payload", async () => {
    const service = fixture();
    const seen: RenderExportRequest[] = [];

    const outcome = await tool(service, renderPort(seen)).handle({ section: "A", format: "ogg" }, { contextKey: "test", isCurrent: () => true });

    expect(outcome.ok, outcome.ok ? "" : outcome.error).toBe(true);
    expect(seen).toHaveLength(1);
    expect(seen[0]?.periodFrames).toBeGreaterThan(0);

    const data = outcome.ok ? (outcome.data as { audio: { mediaType: string; dataBase64: string }; integratedLufs: number | null }) : null;

    expect(data?.audio.mediaType).toBe("audio/ogg");
    expect(data?.audio.dataBase64).toBe("T2dnUw==");
    expect(data?.integratedLufs).toBe(-14.1);

    if (outcome.ok) {
      expect(outcome.summary).toContain("A#1");
      expect(outcome.summary).toContain("-14.1 LUFS");
    }
  });

  it("names the available addresses when the section is not in the form", async () => {
    const service = fixture();

    const outcome = await tool(service, renderPort([])).handle({ section: "Z" }, { contextKey: "test", isCurrent: () => true });

    expect(outcome.ok).toBe(false);

    if (!outcome.ok) {
      expect(outcome.error).toContain("available");
      expect(outcome.error).toContain("A#1");
    }
  });

  it("needs the native runtime", async () => {
    const service = fixture();
    const outcome = await tool(service).handle({ section: "A" }, { contextKey: "test", isCurrent: () => true });

    expect(outcome.ok).toBe(false);

    if (!outcome.ok) {
      expect(outcome.error).toContain("native audio runtime");
    }
  });

  it("validates the format", async () => {
    const service = fixture();

    const outcome = await tool(service, renderPort([])).handle({ section: "A", format: "flac" }, { contextKey: "test", isCurrent: () => true });

    expect(outcome.ok).toBe(false);

    if (!outcome.ok) {
      expect(outcome.error).toContain("format must be one of ogg, wav16");
    }
  });

  it("returns the whole song as mastered in song mode, without a section", async () => {
    const service = fixture();
    const songs: RenderSongRequest[] = [];

    const port = {
      ...renderPort([]),
      renderSong: (request: RenderSongRequest) => {
        songs.push(request);

        return Promise.resolve({
          format: "ogg",
          mimeType: "audio/ogg",
          dataBase64: "T2dnUw==",
          bytes: 9_000,
          frames: 48_000 * 30,
          integratedLufs: -12,
          truePeakDb: -1,
          steadyState: false,
          policy: "song",
        });
      },
    };

    const outcome = await tool(service, port).handle({ mode: "song" }, { contextKey: "test", isCurrent: () => true });

    expect(outcome.ok && outcome.summary).toContain("whole song: ogg, 30 s");
    expect(songs[0]?.format).toBe("ogg");
    expect(songs[0]?.plan.tracks.length).toBeGreaterThan(0);
    expect((await tool(service, port).handle({ mode: "loop" }, { contextKey: "test", isCurrent: () => true })).ok).toBe(false);
  });
});
