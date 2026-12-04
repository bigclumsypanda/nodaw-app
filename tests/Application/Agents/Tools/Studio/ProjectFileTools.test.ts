import { describe, expect, it } from "vitest";

import type { MusicToolSetDependencies } from "@/Application/Agents/Interfaces/MusicToolSetDependencies";
import { AgentToolSetFactory } from "@/Application/Agents/Tools/AgentToolSetFactory";
import type { NoDawToolOutcome } from "@/Application/Agents/Types/NoDawToolOutcome";
import { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import { FakeAssistantFileServices } from "@test/Fakes/FakeAssistantFileServices";
import { InMemoryProjectFilePort } from "@test/Fakes/InMemoryProjectFilePort";
import { InMemoryProjectRecoveryPort } from "@test/Fakes/InMemoryProjectRecoveryPort";

const MUSIC = "/home/user/Music/NoDAW";

function fixture()
{
  const port = new InMemoryProjectFilePort();
  const files = new ProjectFileService(port, new InMemoryProjectRecoveryPort());
  const services = new FakeAssistantFileServices();
  files.createProject("Night Drive");

  const dependencies: MusicToolSetDependencies = {
    projectFiles: files,
    assistantFiles: services,
    projectFileActions: {
      admit: (path, purpose) => port.grantAssistantProjectPath(path, purpose),
      open: async (path) => void (await files.openProject(path)),
      create: (name) => Promise.resolve(void files.createProject(name)),
    },
  };

  return { files, dependencies, services, port };
}

async function call(dependencies: MusicToolSetDependencies, name: string, input: Record<string, unknown>): Promise<NoDawToolOutcome>
{
  const tool = AgentToolSetFactory.createForMcp(dependencies).find((entry) => entry.name === name);

  if (tool === undefined) {
    throw new Error(`no tool ${name}`);
  }

  return tool.handle(input, { contextKey: "test", isCurrent: () => true });
}

function errorOf(outcome: NoDawToolOutcome): string
{
  return outcome.ok ? "" : outcome.error;
}

describe("project file tools (MCP)", () => {
  it("saves a new project as a file at any path and then in place, never over another file unasked", async () => {
    const { files, dependencies, services } = fixture();

    expect(errorOf(await call(dependencies, "save_project", {}))).toContain("no file yet");

    const saved = await call(dependencies, "save_project", { path: `${MUSIC}/Night Drive` });

    expect(saved.ok && saved.data).toEqual({ path: `${MUSIC}/Night Drive.nodaw` });
    expect(files.canonicalPath()).toBe(`${MUSIC}/Night Drive.nodaw`);
    expect(files.status()).toBe("saved");
    expect((await call(dependencies, "save_project", {})).ok).toBe(true);

    files.createProject("Other");
    expect(errorOf(await call(dependencies, "save_project", { path: `${MUSIC}/Night Drive.nodaw` }))).toContain("already exists");
    expect(errorOf(await call(dependencies, "save_project", { path: "relative/elsewhere.nodaw" }))).toContain("not an absolute path");
    expect(services.recorded).toEqual([`Saved the project as ${MUSIC}/Night Drive.nodaw`]);
  });

  it("opens a project it saved, but not over unsaved work", async () => {
    const { files, dependencies } = fixture();

    await call(dependencies, "save_project", { path: `${MUSIC}/Night Drive.nodaw` });
    files.createProject("Sketch");
    files.songs.create("Idea");

    expect(errorOf(await call(dependencies, "open_project", { path: `${MUSIC}/Night Drive.nodaw` }))).toContain("unsaved changes");

    await call(dependencies, "save_project", { path: `${MUSIC}/Sketch.nodaw` });

    const opened = await call(dependencies, "open_project", { path: `${MUSIC}/Night Drive.nodaw` });

    expect(opened.ok && opened.summary).toContain(`Opened "Night Drive"`);
    expect(files.get().name).toBe("Night Drive");
  });

  it("starts a new project when the open one is saved, then saves it at a path", async () => {
    const { files, dependencies } = fixture();

    files.songs.create("Idea");
    expect(errorOf(await call(dependencies, "new_project", { name: "Fairy Tail" }))).toContain("unsaved changes");

    await call(dependencies, "save_project", { path: `${MUSIC}/Night Drive.nodaw` });

    const started = await call(dependencies, "new_project", { name: "Fairy Tail" });

    expect(started).toMatchObject({ ok: true, data: { project: "Fairy Tail", songs: [{ id: "s1" }] } });
    expect(files.get().name).toBe("Fairy Tail");
    expect(files.canonicalPath()).toBeNull();
    expect((await call(dependencies, "save_project", { path: `${MUSIC}/Fairy Tail` })).ok).toBe(true);
  });
});
