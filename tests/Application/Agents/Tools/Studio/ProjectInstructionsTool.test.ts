import { describe, expect, it } from "vitest";

import { AgentLibrary } from "@/Application/AgentLibrary/Models/AgentLibrary";
import type { MusicToolSetDependencies } from "@/Application/Agents/Interfaces/MusicToolSetDependencies";
import { AgentToolSetFactory } from "@/Application/Agents/Tools/AgentToolSetFactory";
import type { NoDawToolOutcome } from "@/Application/Agents/Types/NoDawToolOutcome";
import { ProjectAgentResourcesServiceFactory } from "@/Application/Projects/AgentResources/ProjectAgentResourcesServiceFactory";
import { MAX_PROJECT_INSTRUCTIONS_LENGTH } from "@/Application/Projects/Config/AgentResourceConfig";
import { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import { InMemoryAgentLibraryStore } from "@test/Fakes/InMemoryAgentLibraryStore";
import { InMemoryProjectFilePort } from "@test/Fakes/InMemoryProjectFilePort";
import { InMemoryProjectRecoveryPort } from "@test/Fakes/InMemoryProjectRecoveryPort";

function fixture(): { readonly files: ProjectFileService; readonly dependencies: MusicToolSetDependencies }
{
  const files = new ProjectFileService(new InMemoryProjectFilePort(), new InMemoryProjectRecoveryPort());

  files.createProject("Instructions");

  return { files, dependencies: { projectFiles: files, instructions: ProjectAgentResourcesServiceFactory.create(files, new AgentLibrary(new InMemoryAgentLibraryStore())) } };
}

async function call(dependencies: MusicToolSetDependencies, input: Record<string, unknown>): Promise<NoDawToolOutcome>
{
  const tool = AgentToolSetFactory.createForMcp(dependencies).find((entry) => entry.name === "project_instructions");

  if (tool === undefined) {
    throw new Error("no project_instructions tool");
  }

  return tool.handle(input, { contextKey: "test", isCurrent: () => true });
}

describe("project_instructions", () => {
  it("writes and appends the project's instructions, each one Undo step", async () => {
    const { files, dependencies } = fixture();

    expect((await call(dependencies, { action: "read" })).ok).toBe(true);
    expect((await call(dependencies, { action: "write", markdown: "Instrumental only." })).ok).toBe(true);
    expect((await call(dependencies, { action: "append", markdown: "Warm acoustic palette." })).ok).toBe(true);
    expect(files.current()?.agentConfiguration.instructions.markdown).toBe("Instrumental only.\n\nWarm acoustic palette.");

    const off = await call(dependencies, { action: "write", enabled: false });

    expect(off.ok && off.data).toMatchObject({ enabled: false, markdown: "Instrumental only.\n\nWarm acoustic palette." });

    files.undo();
    files.undo();
    expect(files.current()?.agentConfiguration.instructions).toMatchObject({ markdown: "Instrumental only.", enabled: true });
  });

  it("refuses text over the limit and needs the app", async () => {
    const { dependencies } = fixture();
    const long = await call(dependencies, { action: "write", markdown: "x".repeat(MAX_PROJECT_INSTRUCTIONS_LENGTH + 1) });
    const headless = await call({ projectFiles: dependencies.projectFiles }, { action: "read" });

    expect(long.ok ? "" : long.error).toContain("at most");
    expect(headless.ok).toBe(false);
  });
});
