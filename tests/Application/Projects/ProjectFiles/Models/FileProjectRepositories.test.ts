import { describe, expect, it } from "vitest";

import { ProjectInstructionsStore } from "@/Application/Projects/AgentResources/ProjectInstructionsStore";
import type { ProjectFileAccessor } from "@/Application/Projects/ProjectFiles/Interfaces/ProjectFileAccessor";
import { FileProjectInstructionsRepository } from "@/Application/Projects/ProjectFiles/Models/FileProjectInstructionsRepository";
import { ProjectFileFactory } from "@/Domain/Project/Models/ProjectFileFactory";

function createAccessor(): ProjectFileAccessor & { current(): ReturnType<ProjectFileAccessor["get"]> }
{
  let project = ProjectFileFactory.create({});

  return {
    current: () => project,
    get: () => project,
    update: (next) => {
      project = next;
    },
  };
}

describe("file-backed project instructions", () => {
  it("persists instructions through the open file with validation", async () => {
    const accessor = createAccessor();
    const store = new ProjectInstructionsStore(new FileProjectInstructionsRepository(accessor), () => "2026-09-16T00:00:00.000Z");
    const projectId = accessor.get().id as string;
    const saved = await store.save({ enabled: true, markdown: "# Guide", projectId });

    expect(saved.markdown).toEqual("# Guide");
    expect((await store.load(projectId)).markdown).toEqual("# Guide");
  });
});
