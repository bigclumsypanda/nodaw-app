import { expect, it } from "vitest";

import { EMPTY_SONG_METADATA } from "@/Domain/Project/Config/EmptyMetadataConfig";
import { ProjectFileFactory } from "@/Domain/Project/Models/ProjectFileFactory";

it("creates an independent unsaved music project with one empty song", () => {
  const first = ProjectFileFactory.create({ name: "Album" });

  expect(first.id).not.toBe(ProjectFileFactory.create().id);
  expect(first.songs).toEqual([{ id: "s1", name: "Song 1", createdAt: first.createdAt, updatedAt: first.createdAt, score: "", frozen: [], metadata: EMPTY_SONG_METADATA }]);
  expect(first.agentConfiguration.instructions.markdown).toBe("");
});
