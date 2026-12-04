import { describe, expect, it } from "vitest";

import { ProjectFileSummarizer } from "@/Application/Home/Models/ProjectFileSummarizer";
import { ProjectFileFactory } from "@/Domain/Project/Models/ProjectFileFactory";
import { ProjectSongEdits } from "@/Domain/Project/Models/ProjectSongEdits";

import { EXAMPLE_SCORE } from "@test/ScoreFixtures";

describe("ProjectFileSummarizer", () => {
  it("summarizes every song: facts, form shape, length, counts and tracks by role", () => {
    const created = ProjectFileFactory.create({ name: "Summary sketch" });
    const project = ProjectSongEdits.create(ProjectSongEdits.withScore(created, "s1", EXAMPLE_SCORE, created.createdAt), { name: "Blank", now: created.createdAt }).project;
    const summary = ProjectFileSummarizer.summarize(project, 2);
    const [song, blank] = summary.songs;

    expect(summary).toMatchObject({ name: "Summary sketch", soundCount: 2 });
    expect(song).toMatchObject({ id: "s1", name: "Song 1", tempo: 92, key: "D dorian", meter: "4/4", bars: 40, sectionCount: 4, trackCount: 4, layerCount: 1 });
    expect(song?.form.map((entry) => entry.section)).toEqual(["intro", "A", "B", "A", "B", "outro"]);
    expect(song?.roles).toEqual([{ role: "pad", count: 1 }, { role: "bass", count: 1 }, { role: "drums", count: 1 }, { role: "lead", count: 1 }]);
    expect(song?.durationSeconds).toBeCloseTo((40 * 4 * 60) / 92, 5);
    expect(blank).toMatchObject({ name: "Blank", bars: 0, trackCount: 0, durationSeconds: 0, form: [], roles: [] });
  });
});
