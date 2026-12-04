import { describe, expect, it } from "vitest";

import { ProjectFileFactory } from "@/Domain/Project/Models/ProjectFileFactory";
import { ProjectSongEdits } from "@/Domain/Project/Models/ProjectSongEdits";
import { ProjectSongError } from "@/Domain/Project/Models/ProjectSongError";

const NOW = "2026-10-10T12:00:00.000Z";

describe("ProjectSongEdits", () => {
  it("adds songs with fresh ids and free default names", () => {
    const project = ProjectFileFactory.create({ name: "Soundtrack" });
    const second = ProjectSongEdits.create(project, { now: NOW });
    const third = ProjectSongEdits.create(second.project, { name: "Boss", score: "song tempo=150", now: NOW });
    const removed = ProjectSongEdits.remove(third.project, "s2", NOW);

    expect(second.song).toMatchObject({ id: "s2", name: "Song 2", score: "", frozen: [] });
    expect(third.song).toMatchObject({ id: "s3", name: "Boss", score: "song tempo=150" });
    expect(ProjectSongEdits.create(removed, { now: NOW }).song).toMatchObject({ id: "s4", name: "Song 3" });
  });

  it("duplicates a song right after it, with its score and freezes, and keeps the other songs as they were", () => {
    const base = ProjectSongEdits.create(ProjectFileFactory.create(), { name: "Battle", now: NOW }).project;
    const frozen = ProjectSongEdits.withFrozen(ProjectSongEdits.withScore(base, "s1", "song tempo=90", NOW), "s1", [{ track: "lead", hash: "a".repeat(64), fingerprint: "ab", frames: 1 }], NOW);
    const copy = ProjectSongEdits.duplicate(frozen, "s1", { now: NOW });

    expect(copy.project.songs.map((song) => song.name)).toEqual(["Song 1", "Song 1 copy", "Battle"]);
    expect(copy.song).toMatchObject({ id: "s3", score: "song tempo=90", frozen: frozen.songs[0]?.frozen });
    expect(copy.project.songs[2]).toBe(frozen.songs[1]);
  });

  it("renames, reorders and edits one song, leaving the others untouched", () => {
    const project = ProjectSongEdits.create(ProjectFileFactory.create(), { name: "Battle", now: NOW }).project;
    const renamed = ProjectSongEdits.rename(project, "s2", "  Final battle ", NOW);
    const moved = ProjectSongEdits.move(renamed, 1, 0);
    const scored = ProjectSongEdits.withScore(moved, "s1", "song tempo=100", NOW);

    expect(moved.songs.map((song) => song.name)).toEqual(["Final battle", "Song 1"]);
    expect(scored.songs[0]).toBe(moved.songs[0]);
    expect(scored.songs[1]).toMatchObject({ id: "s1", score: "song tempo=100", updatedAt: NOW });
    expect(ProjectSongEdits.rename(project, "s2", "Battle", NOW)).toBe(project);
    expect(ProjectSongEdits.move(project, 0, 5)).toBe(project);
  });

  it("refuses the last song, an unknown one, taken or empty names", () => {
    const single = ProjectFileFactory.create();
    const two = ProjectSongEdits.create(single, { name: "Battle", now: NOW }).project;

    expect(() => ProjectSongEdits.remove(single, "s1", NOW)).toThrow(ProjectSongError);
    expect(() => ProjectSongEdits.remove(two, "s9", NOW)).toThrow('No song `s9`; the songs are s1 "Song 1", s2 "Battle".');
    expect(() => ProjectSongEdits.rename(two, "s1", "battle", NOW)).toThrow('Another song is already named "battle".');
    expect(() => ProjectSongEdits.rename(two, "s1", "   ", NOW)).toThrow(ProjectSongError);
    expect(() => ProjectSongEdits.create(two, { name: "Battle", now: NOW })).toThrow(ProjectSongError);
  });
});
