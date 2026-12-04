import { describe, expect, it } from "vitest";

import { SoundShelves } from "@/Application/Agents/Models/SoundShelves";
import { ProjectFileFactory } from "@/Domain/Project/Models/ProjectFileFactory";
import { ProjectSongEdits } from "@/Domain/Project/Models/ProjectSongEdits";
import { WorkspaceFileEdits } from "@/Domain/Project/Models/WorkspaceFileEdits";
import { TurnContextBuilder } from "@/Views/Models/Chat/Runtime/TurnContextBuilder";

describe("TurnContextBuilder", () => {
  it("names the one selected section, or every section when several are selected", () => {
    const project = ProjectFileFactory.create({ name: "Long rock" });

    expect(TurnContextBuilder.project({ project, activeSongId: "s1", focus: { track: "bass", section: "A", occurrence: 2, variant: null, sections: ["A#2"] } })).toContain(
      "Selected on the board: track bass, section A#2.",
    );

    expect(TurnContextBuilder.project({ project, activeSongId: "s1", focus: { track: null, section: "A", occurrence: 2, variant: null, sections: ["intro#1", "A#2"] } })).toContain(
      "Selected on the board: sections intro#1, A#2.",
    );
  });

  it("names the active song, and lists every song by id when there are several, marking the empty ones", () => {
    const created = ProjectFileFactory.create({ name: "Soundtrack" });
    const project = ProjectSongEdits.create(ProjectSongEdits.withScore(created, "s1", "song tempo=90", created.createdAt), { name: "Battle", now: created.createdAt }).project;

    expect(TurnContextBuilder.project({ project: created, activeSongId: "s1" })).toContain(`Active song: s1 "Song 1" (the project's only song, empty; songs creates more).`);

    const context = TurnContextBuilder.project({ project, activeSongId: "s2" });

    expect(context).toContain(`Songs (2): s1 "Song 1", s2 "Battle" (active, empty).`);
    expect(context).toContain(`Active song: s2 "Battle". The music tools read and edit only the active song`);
  });

  it("lists the project's files by name and kind, an audio take with its summary, and says nothing of files when there are none", () => {
    const created = ProjectFileFactory.create({ name: "Soundtrack" });

    const project = WorkspaceFileEdits.add(created, [
      { name: "brief.pdf", mediaType: "application/pdf", sizeBytes: 10, sha256: "a".repeat(64) },
      { name: "mood.png", mediaType: "image/png", sizeBytes: 10, sha256: "b".repeat(64) },
      { name: "take.mp3", mediaType: "audio/mpeg", sizeBytes: 10, sha256: "c".repeat(64) },
    ], created.createdAt).project;

    const take = project.files.find((file) => file.name === "take.mp3")?.id ?? "";

    expect(TurnContextBuilder.project({ project, activeSongId: "s1" })).toContain("Files (3, read with read_project_file): brief.pdf (document), mood.png (picture), take.mp3 (audio take).");

    expect(TurnContextBuilder.project({ project, activeSongId: "s1", takes: new Map([[take, "100 BPM · 4/4 · C major · form verse 8 | chorus 8"]]) })).toContain(
      "take.mp3 (audio take: 100 BPM · 4/4 · C major · form verse 8 | chorus 8).",
    );

    expect(TurnContextBuilder.project({ project: created, activeSongId: "s1" })).not.toContain("Files");
  });

  it("ends with the studio overview: the library's shelves, and the plugins where they are hosted", () => {
    const project = ProjectFileFactory.create({ name: "Studio" });
    const studio = SoundShelves.studio({}, project);
    const context = TurnContextBuilder.project({ project, activeSongId: "s1", studio });

    expect(context.endsWith(studio ?? "-")).toBe(true);
    expect(studio).toContain("browse_sounds path=<shelf>");
    expect(studio).toMatch(/^- keys \(\d+\): /mu);
    expect(studio).not.toContain("Installed plugins");
    expect(SoundShelves.studio({}, null)).toBeNull();
  });
});
