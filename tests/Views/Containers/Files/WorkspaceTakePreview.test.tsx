// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { useSyncExternalStore } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { SongAnalysis } from "@/Application/Audio/Types/SongAnalysis";
import { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import { TakeAnalyses } from "@/Application/Projects/Takes/Models/TakeAnalyses";
import { TakeAudioTrack } from "@/Application/Projects/Takes/Models/TakeAudioTrack";
import { TakeCardReader } from "@/Application/Projects/Takes/Models/TakeCardReader";
import { WorkspaceFileService } from "@/Application/Projects/Workspace/Models/WorkspaceFileService";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import { WorkspaceFileEdits } from "@/Domain/Project/Models/WorkspaceFileEdits";
import { WorkspaceFilesPanel } from "@/Views/Containers/Files/WorkspaceFilesPanel";
import type { WorkspaceTakeServices } from "@/Views/Models/Files/Interfaces/WorkspaceTakeServices";
import { I18nInitializer } from "@/Views/Translations";
import { FakeMusicAnalysisPort } from "@test/Fakes/FakeMusicAnalysisPort";
import { InMemoryProjectFilePort } from "@test/Fakes/InMemoryProjectFilePort";
import { InMemoryProjectRecoveryPort } from "@test/Fakes/InMemoryProjectRecoveryPort";
import { renderWithNotifications } from "@test/render-with-notifications";
import { SyntheticTake } from "@test/Takes/SyntheticTake";

const TAKE = "f".repeat(64);

function Harness({ files, service, takes }: { readonly files: ProjectFileService; readonly service: WorkspaceFileService; readonly takes: WorkspaceTakeServices })
{
  const project = useSyncExternalStore((listener) => files.subscribe(listener), () => files.get());

  return <WorkspaceFilesPanel files={project.files} read={() => Promise.reject(new Error("no preview"))} service={service} takes={takes} onMention={vi.fn()} onUndo={() => files.undo()} />;
}

function setup(): { readonly files: ProjectFileService; readonly port: FakeMusicAnalysisPort; readonly analyses: TakeAnalyses }
{
  const files = new ProjectFileService(new InMemoryProjectFilePort(), new InMemoryProjectRecoveryPort());

  files.createProject("Takes");
  files.update(WorkspaceFileEdits.add(files.get(), [{ name: "takeA.mp3", mediaType: "audio/mpeg", sizeBytes: 1000, sha256: TAKE }], "2026-10-10T00:00:00Z").project, "add take", "files");

  const port = new FakeMusicAnalysisPort();
  const blobs = { readWorkspaceFile: () => Promise.reject(new Error("no bytes")) };
  const analyses = new TakeAnalyses(files, port);

  const service = new WorkspaceFileService(files, {
    pickWorkspaceFiles: () => Promise.resolve(null),
    importDroppedWorkspaceFiles: () => Promise.resolve({ files: [], rejected: [] }),
    importNamedWorkspaceFiles: () => Promise.resolve({ files: [], rejected: [] }),
    importWorkspaceFile: () => Promise.reject(new Error("no import")),
    ...blobs,
    exportWorkspaceFile: () => Promise.resolve(false),
    pickCoverPicture: () => Promise.resolve(null),
    coverThumbnail: () => Promise.reject(new Error("no covers here")),
  });

  const takes: WorkspaceTakeServices = {
    analyses,
    cards: new TakeCardReader(analyses, files, blobs),
    audio: port,
    readBytes: () => Promise.reject(new Error("no bytes")),
    onNewSong: (name, score) => {
      files.songs.create(name, score);

      return true;
    },
    songSections: () => [...new Set(ScoreParser.parse({ text: files.currentSong()?.score ?? "" }).form.map((entry) => entry.section))],
    onUseInSong: (file, clip) => {
      const outcome = files.applyScoreTransaction(TakeAudioTrack.commands(ScoreParser.parse({ text: files.currentSong()?.score ?? "" }), file, clip), { source: "user" });

      return outcome.ok ? null : outcome.error;
    },
    onOpenContent: vi.fn(),
  };

  analyses.start();
  renderWithNotifications(<Harness files={files} service={service} takes={takes} />);

  return { files, port, analyses };
}

describe("audio takes in Files", () => {
  beforeEach(() => {
    I18nInitializer.setup("en");
  });

  it("shows where a take's analysis stands on its tile", async () => {
    const { port } = setup();
    const badge = await screen.findByTestId("take-status-f1");

    await waitFor(() => expect(badge).toHaveTextContent("Waiting"));

    act(() => port.emit({ sha256: TAKE, job: "analysis", stage: "separate", fraction: 0.42, etaSeconds: 20 }));
    expect(badge).toHaveTextContent("Analyzing 42%");

    port.status = { state: "unavailable", message: "the music-analysis pack is not installed" };
    act(() => port.emit({ sha256: TAKE, job: "analysis", stage: "failed", fraction: 0, etaSeconds: null }));
    await waitFor(() => expect(badge).toHaveTextContent("Needs the Music analysis pack"));
  });

  it("puts a file that is not analyzed into the song as it is, one Undo step", async () => {
    const { files, port } = setup();

    port.status = { state: "unavailable", message: "the music-analysis pack is not installed" };
    act(() => port.emit({ sha256: TAKE, job: "analysis", stage: "failed", fraction: 0, etaSeconds: null }));

    act(() => {
      files.songs.create("Song", "song tempo=120 key=C:major meter=4/4 swing=0 seed=1 gen=1\nform A:8\n");
    });

    fireEvent.doubleClick(screen.getByTestId("workspace-file-f1"));
    await screen.findByTestId("take-pending");
    fireEvent.click(await screen.findByTestId("take-use-in-song"));
    fireEvent.click(await screen.findByTestId("take-use-in-song-add"));

    const score = files.currentSong()?.score ?? "";

    expect(score).toContain("track audio take=takeA stem=original role=keys");
    expect(score).toContain("audio A audio warp=off");

    act(() => files.undo());
    expect(files.currentSong()?.score).not.toContain("take takeA");
  });

  it("opens a ready take with its facts and makes a new song of its sketch in one Undo step", async () => {
    const { files, port, analyses } = setup();
    const analysis = SyntheticTake.analysis({ tempo: 110, tonic: 0, mode: "major", sections: [{ bars: 8, chords: ["0:maj", "5:maj"], timbre: 10, loudness: -14, lyrics: null }] });

    port.analyses.set(
      TAKE,
      { ...analysis, version: 2, sha256: TAKE, sampleRate: 44_100, models: [], stems: { drums: "", bass: "", other: "", vocals: "", vocalsClean: [] } } as unknown as SongAnalysis,
    );

    port.requestStatus = { state: "ready" };
    await act(() => analyses.retry(TAKE));

    fireEvent.doubleClick(screen.getByTestId("workspace-file-f1"));

    expect(await screen.findByTestId("take-facts")).toHaveTextContent("110 BPM");
    expect(screen.queryByText("Card")).not.toBeInTheDocument();
    expect(screen.getByTestId("take-sections")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("take-new-song"));

    const made = files.get().songs.at(-1);

    expect(made?.name).toBe("takeA");
    expect(made?.score).toContain("song tempo=110 key=C:major");
    expect(files.activeSong().id).toBe(made?.id);
    await waitFor(() => expect(screen.queryByTestId("take-preview")).not.toBeInTheDocument());

    act(() => files.undo());
    expect(files.get().songs).toHaveLength(1);

    act(() => {
      files.songs.create("Song", "song tempo=120 key=C:major meter=4/4 swing=0 seed=1 gen=1\nform A:8\n");
    });

    fireEvent.doubleClick(screen.getByTestId("workspace-file-f1"));
    fireEvent.click(await screen.findByTestId("take-use-in-song"));
    fireEvent.click(await screen.findByTestId("take-use-in-song-add"));

    const score = files.currentSong()?.score ?? "";

    expect(score).toContain('take takeA = f1 "takeA.mp3"');
    expect(score).toContain("track vox take=takeA stem=vocals role=lead");
    expect(score).toContain("vox A audio from=1 bars=8");

    act(() => files.undo());
    expect(files.currentSong()?.score).not.toContain("take takeA");
  });
});
