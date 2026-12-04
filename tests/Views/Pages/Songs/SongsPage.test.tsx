// @vitest-environment jsdom
import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ProjectFile } from "@/Domain/Project/Interfaces/ProjectFile";
import { ProjectFileFactory } from "@/Domain/Project/Models/ProjectFileFactory";
import { ProjectSongEdits } from "@/Domain/Project/Models/ProjectSongEdits";
import type { SongListActions } from "@/Views/Models/Song/Interfaces/SongListActions";
import { PlaybackTelemetryStore } from "@/Views/Models/Song/Models/PlaybackTelemetryStore";
import { SongsPage } from "@/Views/Pages/Songs/SongsPage";
import { I18nInitializer } from "@/Views/Translations";
import { EXAMPLE_SCORE } from "@test/ScoreFixtures";

function soundtrack(): ProjectFile
{
  const created = ProjectFileFactory.create({ name: "Soundtrack" });

  return ProjectSongEdits.create(ProjectSongEdits.withScore(created, "s1", EXAMPLE_SCORE, created.createdAt), { name: "Battle", now: created.createdAt }).project;
}

function renderPage(project: ProjectFile): SongListActions
{
  const actions: SongListActions = { play: vi.fn(), open: vi.fn(), rename: vi.fn(), duplicate: vi.fn(), remove: vi.fn(), move: vi.fn() };

  render(<SongsPage actions={actions} activeSongId="s1" project={project} soundCount={0} telemetry={new PlaybackTelemetryStore()} onCreate={vi.fn()} />);

  return actions;
}

describe("SongsPage", () => {
  beforeEach(() => {
    I18nInitializer.setup("en");
  });

  it("lists every song with its facts and marks the one open in the studio", () => {
    renderPage(soundtrack());

    const active = screen.getByTestId("song-row-s1");

    expect(active).toHaveAttribute("data-active", "true");
    expect(within(active).getByText("Open now")).toBeInTheDocument();
    expect(within(active).getByText(/1:44 · 92 BPM · D dorian · 4\/4 · 4 tracks/u)).toBeInTheDocument();
    expect(within(screen.getByTestId("song-row-s2")).getByText(/Empty/u)).toBeInTheDocument();
    expect(screen.getByTestId("songs-totals")).toHaveTextContent("2 songs");
  });

  it("plays and opens a song, and shows a song's details with its tracks on click", () => {
    const project = ProjectSongEdits.withScore(soundtrack(), "s2", "song tempo=140 key=E:minor meter=4/4 seed=1 gen=1\nform A:8\ntrack lead sound=synth/saw-lead role=lead\n", "");
    const actions = renderPage(project);

    fireEvent.click(screen.getByTestId("song-play-s2"));
    fireEvent.click(screen.getByTestId("song-row-open-s2"));

    expect(actions.play).toHaveBeenCalledWith("s2");
    expect(actions.open).toHaveBeenCalledWith("s2");

    fireEvent.click(screen.getByTestId("song-row-toggle-s2"));

    const details = screen.getByTestId("song-details-s2");

    expect(within(details).getByText("lead")).toBeInTheDocument();
    expect(within(details).getByText("140 BPM")).toBeInTheDocument();
    fireEvent.click(within(details).getByRole("button", { name: "Delete" }));
    expect(actions.remove).toHaveBeenCalledWith("s2");
  });
});
