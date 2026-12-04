import { describe, expect, it } from "vitest";

import { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import { InMemoryProjectFilePort } from "@test/Fakes/InMemoryProjectFilePort";
import { InMemoryProjectRecoveryPort } from "@test/Fakes/InMemoryProjectRecoveryPort";

function album(): ProjectFileService
{
  const files = new ProjectFileService(new InMemoryProjectFilePort(), new InMemoryProjectRecoveryPort());

  files.createProject("Album");
  files.applyScoreTransaction([{ kind: "setHeader", tempo: 90 }]);
  files.songs.create("Battle");
  files.applyScoreTransaction([{ kind: "setHeader", tempo: 140 }]);

  return files;
}

const tempos = (files: ProjectFileService): readonly string[] => files.get().songs.map((song) => song.score.match(/tempo=(\d+)/u)?.[1] ?? "-");

describe("ProjectSongService", () => {
  it("makes a new song active, and score edits reach only the active song", () => {
    const files = album();

    expect(files.get().songs.map((song) => `${song.id} ${song.name}`)).toEqual(["s1 Song 1", "s2 Battle"]);
    expect(files.activeSong().id).toBe("s2");
    expect(tempos(files)).toEqual(["90", "140"]);
  });

  it("switches songs without an edit: no revision, no Undo step", () => {
    const files = album();
    const revision = files.revision;

    files.activateSong("s1");

    expect(files.activeSong().id).toBe("s1");
    expect(files.revision).toBe(revision);

    files.undo();

    expect(files.activeSong().id).toBe("s2");
    expect(tempos(files)).toEqual(["90", "-"]);

    files.activateSong("s1");
    files.redo();

    expect(files.activeSong().id).toBe("s2");
    expect(tempos(files)).toEqual(["90", "140"]);
  });

  it("deletes a song at once, moves to the song in its place, and Undo brings it back", () => {
    const files = album();

    files.songs.duplicate("s2", "Battle reprise");
    files.activateSong("s3");
    files.songs.remove("s3");

    expect(files.get().songs.map((song) => song.name)).toEqual(["Song 1", "Battle"]);
    expect(files.activeSong().id).toBe("s2");

    files.undo();

    expect(files.activeSong()).toMatchObject({ id: "s3", name: "Battle reprise" });
    expect(() => files.songs.remove("s9")).toThrow("No song `s9`");
  });

  it("reorders and renames as Undo steps; the last song cannot be deleted", () => {
    const files = album();

    files.songs.move(1, 0);
    files.songs.rename("s1", "Menu");

    expect(files.get().songs.map((song) => song.name)).toEqual(["Battle", "Menu"]);

    files.undo();
    files.undo();

    expect(files.get().songs.map((song) => song.name)).toEqual(["Song 1", "Battle"]);

    files.songs.remove("s1");

    expect(() => files.songs.remove("s2")).toThrow("a project keeps at least one");
  });

  it("opens a saved project on the song changed last", async () => {
    const files = album();

    files.activateSong("s1");
    files.applyScoreTransaction([{ kind: "setHeader", tempo: 95 }]);
    files.activateSong("s2");
    await files.saveProjectAs();
    await files.openProject("/mem/project.nodaw");

    expect(files.activeSong().id).toBe("s1");
    expect(tempos(files)).toEqual(["95", "140"]);
  });
});
