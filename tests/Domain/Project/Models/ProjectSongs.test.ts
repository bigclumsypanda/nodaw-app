import { describe, expect, it } from "vitest";

import { ProjectFileFactory } from "@/Domain/Project/Models/ProjectFileFactory";
import { ProjectSongEdits } from "@/Domain/Project/Models/ProjectSongEdits";
import { ProjectSongs } from "@/Domain/Project/Models/ProjectSongs";

describe("ProjectSongs", () => {
  it("finds a song by id or by its name, and the most recently changed one", () => {
    const created = ProjectFileFactory.create({ now: () => "2026-10-01T00:00:00.000Z" });
    const project = ProjectSongEdits.create(created, { name: "Battle Theme", now: "2026-10-03T00:00:00.000Z" }).project;
    const older = ProjectSongEdits.withScore(project, "s1", "song tempo=90", "2026-10-02T00:00:00.000Z");

    expect(ProjectSongs.resolve(project, "s2")?.name).toBe("Battle Theme");
    expect(ProjectSongs.resolve(project, " battle theme ")?.id).toBe("s2");
    expect(ProjectSongs.resolve(project, "Menu")).toBeUndefined();
    expect(ProjectSongs.latest(older).id).toBe("s2");
    expect(ProjectSongs.latest(ProjectSongEdits.withScore(older, "s1", "song tempo=95", "2026-10-04T00:00:00.000Z")).id).toBe("s1");
  });
});
