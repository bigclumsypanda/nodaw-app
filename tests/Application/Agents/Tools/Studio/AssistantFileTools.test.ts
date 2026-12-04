import { describe, expect, it, vi } from "vitest";

import type { MusicToolSetDependencies } from "@/Application/Agents/Interfaces/MusicToolSetDependencies";
import { AgentToolSetFactory } from "@/Application/Agents/Tools/AgentToolSetFactory";
import type { NoDawToolOutcome } from "@/Application/Agents/Types/NoDawToolOutcome";
import { GearAssigner } from "@/Application/Gear/Models/GearAssigner";
import { GearLibrary } from "@/Application/Gear/Models/GearLibrary";
import { PreferencesServiceFactory } from "@/Application/Preferences/Models/PreferencesServiceFactory";
import { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import { contentIndexPackFixture } from "@test/Fakes/ContentIndexPackFixture";
import { contentPackFixture } from "@test/Fakes/ContentPackFixture";
import { FakeAssistantFileServices } from "@test/Fakes/FakeAssistantFileServices";
import { FakeGearLibraryPort } from "@test/Fakes/FakeGearLibraryPort";
import { memoryPreferenceRepository } from "@test/Fakes/FakeMcpServerController";
import { InMemoryProjectFilePort } from "@test/Fakes/InMemoryProjectFilePort";
import { InMemoryProjectRecoveryPort } from "@test/Fakes/InMemoryProjectRecoveryPort";

const LIBRARIES = "/home/user/Documents/NoDAW/Libraries";
const EXPORTS = "/home/user/Music/NoDAW";

function project(): ProjectFileService
{
  const files = new ProjectFileService(new InMemoryProjectFilePort(), new InMemoryProjectRecoveryPort());

  files.createProject("Album");
  files.songs.create("Second");

  return files;
}

async function call(dependencies: MusicToolSetDependencies, name: string, input: Record<string, unknown>, mcp = false, remote = false): Promise<NoDawToolOutcome>
{
  const tools = mcp ? AgentToolSetFactory.createForMcp(dependencies) : AgentToolSetFactory.create(dependencies);
  const tool = tools.find((entry) => entry.name === name);

  if (tool === undefined) {
    throw new Error(`no tool ${name}`);
  }

  return tool.handle(input, { contextKey: "test", isCurrent: () => true, ...(remote ? { remote: true } : {}) });
}

function errorOf(outcome: NoDawToolOutcome): string
{
  return outcome.ok ? "" : outcome.error;
}

describe("assistant file tools", () => {
  it("serves a client on another computer, refuses while switched off and needs the desktop app", async () => {
    const files = project();
    const services = new FakeAssistantFileServices();
    const dependencies = { projectFiles: files, assistantFiles: services };

    await call(dependencies, "libraries", { action: "import", path: "/srv/kit" }, true, true);
    expect(services.imports).toHaveLength(1);

    services.on = false;
    expect(errorOf(await call(dependencies, "libraries", { action: "list" }))).toContain("switched the assistant's file actions off");
    expect(errorOf(await call({ projectFiles: files }, "content", { action: "list" }))).toContain("desktop app");
  });

  it("lists, imports, imports again and removes a library only after the user confirmed, all over MCP without a dialog", async () => {
    const files = project();
    const services = new FakeAssistantFileServices();
    const dependencies = { projectFiles: files, assistantFiles: services };

    services.candidates = [{ path: `${LIBRARIES}/Strings`, kind: "folder", format: "sfz", name: "Strings" }];

    const listed = await call(dependencies, "libraries", { action: "list" }, true);

    expect(listed.ok && listed.data).toMatchObject({ folder: LIBRARIES, libraries: [{ path: `${LIBRARIES}/Strings` }], imported: [] });

    const imported = await call(dependencies, "libraries", { action: "import", path: `${LIBRARIES}/Strings` }, true);

    expect(imported.ok && imported.data).toMatchObject({ pack: "user-strings", name: "Strings" });
    expect(services.recorded).toEqual([`Imported library Strings from ${LIBRARIES}/Strings`]);

    services.candidates = [
      { path: `${LIBRARIES}/Strings`, kind: "folder", format: "sfz", name: "Strings" },
      { path: `${LIBRARIES}/Strings/Programs`, kind: "folder", format: "sfz", name: "Programs" },
      { path: `${LIBRARIES}/_downloads/Brass.zip`, kind: "file", format: "sfz", name: "Brass" },
    ];

    const relisted = await call(dependencies, "libraries", { action: "list" }, true);

    expect(relisted.ok && relisted.data).toMatchObject({
      libraries: [
        { path: `${LIBRARIES}/Strings`, imported: "user-strings" },
        { path: `${LIBRARIES}/Strings/Programs`, imported: "user-strings" },
      ],
    });

    expect(relisted.ok && relisted.summary).toContain("2 libraries in");
    expect(relisted.ok && relisted.summary).toContain("0 not imported yet");

    const again = await call(dependencies, "libraries", { action: "reimport", pack: "user-strings" }, true);

    expect(again.ok).toBe(true);
    expect(services.imports.at(-1)).toBe(`${LIBRARIES}/Strings`);

    const unconfirmed = await call(dependencies, "libraries", { action: "remove", pack: "user-strings" });

    expect(errorOf(unconfirmed)).toContain("Ask the user in chat");
    expect(services.removed).toEqual([]);

    expect((await call(dependencies, "libraries", { action: "remove", pack: "user-strings", confirmed: true })).ok).toBe(true);
    expect(services.removed).toEqual(["user-strings"]);
  });

  it("imports a library at any path and, on studio refresh, every new one in the libraries folder", async () => {
    const services = new FakeAssistantFileServices();
    const dependencies = { projectFiles: project(), assistantFiles: services };

    expect((await call(dependencies, "libraries", { action: "import", path: "/mnt/samples/Brass" })).ok).toBe(true);

    services.candidates = [
      { path: `${LIBRARIES}/Piano/Programs`, kind: "folder", format: "sfz", name: "Programs" },
      { path: `${LIBRARIES}/Piano/Extras`, kind: "folder", format: "sfz", name: "Extras" },
      { path: `${LIBRARIES}/Kit.sf2`, kind: "file", format: "sf2", name: "Kit" },
      { path: `${LIBRARIES}/_downloads/Strings.zip`, kind: "file", format: "archive", name: "Strings" },
    ];

    const refreshed = await call(dependencies, "studio", { action: "refresh" }, true);

    expect(refreshed.ok && refreshed.data).toMatchObject({ imported: [expect.stringContaining("Piano"), expect.stringContaining("Kit.sf2")] });
    expect(services.imports).toEqual(["/mnt/samples/Brass", `${LIBRARIES}/Piano`, `${LIBRARIES}/Kit.sf2`]);

    const again = await call(dependencies, "studio", { action: "refresh" }, true);

    expect(again.ok && again.data).toMatchObject({ imported: [] });

    const guide = await call(dependencies, "studio", { action: "guide" }, true);

    expect(guide.ok && guide.summary).toContain(`one folder per library in ${LIBRARIES}`);
    expect(guide.ok && guide.summary).toContain("/home/user/.clap and /home/user/.vst3");
  });

  it("exports every song into any folder or NoDAW's exports folder, never replacing a file unless told to", async () => {
    const files = project();
    const services = new FakeAssistantFileServices();
    const dependencies = { projectFiles: files, assistantFiles: services };

    const exported = await call(dependencies, "export_songs", { folder: `${EXPORTS}/Album`, format: "flac", pattern: "{project} - {nn} {song}" });

    expect(exported.ok && exported.data).toMatchObject({ folder: `${EXPORTS}/Album`, referenceLufs: -9 });
    expect(services.exports[0]).toMatchObject({ songIds: files.get().songs.map((song) => song.id), format: "flac", loudness: "match", overwrite: false, fileNamePattern: "{project} - {nn} {song}" });
    expect(services.recorded).toEqual([`Exported 2 songs to ${EXPORTS}/Album`]);

    expect(errorOf(await call(dependencies, "export_songs", { folder: EXPORTS, pattern: "{project}" }))).toContain("name each song apart");
    expect(errorOf(await call(dependencies, "export_songs", { folder: EXPORTS, songs: ["Missing"] }))).toContain("no song `Missing`");
    expect((await call(dependencies, "export_songs", {})).ok).toBe(true);
    expect(services.exports.at(-1)?.folder).toBe(EXPORTS);
  });

  it("hands a long export over as a job that a later call waits for", async () => {
    vi.useFakeTimers();

    try {
      const files = project();
      const services = new FakeAssistantFileServices();
      const dependencies = { projectFiles: files, assistantFiles: services };
      let release = (): void => undefined;

      services.exportGate = new Promise((resolve) => {
        release = resolve;
      });

      const pending = call(dependencies, "export_songs", { folder: EXPORTS, format: "wav" }, true);

      await vi.advanceTimersByTimeAsync(40_000);

      const started = await pending;
      const job = started.ok ? (started.data as { readonly job: string }).job : "";

      expect(started.ok && started.data).toMatchObject({ running: true, step: { phase: "mix", song: "First" } });

      release();

      const finished = await call(dependencies, "export_songs", { job }, true);

      expect(finished.ok && finished.data).toMatchObject({ folder: EXPORTS, referenceLufs: -9 });
      expect(errorOf(await call(dependencies, "export_songs", { job }, true))).toContain("no export job");
    } finally {
      vi.useRealTimers();
    }
  });

  it("adds a folder to the amp and cabinet library and scans it", async () => {
    const files = project();
    const port = new FakeGearLibraryPort({ [`${LIBRARIES}/Amps`]: [] });
    const library = new GearLibrary(port, PreferencesServiceFactory.create(memoryPreferenceRepository()), () => []);
    const services = new FakeAssistantFileServices();
    const dependencies = { projectFiles: files, assistantFiles: services, gear: { library, assigner: new GearAssigner(files, (item) => library.bytes(item)) } };

    await library.start();

    const added = await call(dependencies, "gear", { action: "add_folder", path: `${LIBRARIES}/Amps` });

    expect(added.ok && added.data).toMatchObject({ folders: [`${LIBRARIES}/Amps`] });
    expect(port.granted).toEqual([`${LIBRARIES}/Amps`]);
    expect(port.scanned.at(-1)).toContain(`${LIBRARIES}/Amps`);
    expect(services.recorded).toEqual([`Added ${LIBRARIES}/Amps to the amp and cabinet library`]);
  });

  it("installs an indexed pack with its license and leaves packs with terms to the user", async () => {
    const services = new FakeAssistantFileServices();
    const dependencies = { projectFiles: project(), assistantFiles: services };

    services.contentIndex = {
      format: { id: "nodaw/content-index", version: 1 },
      packs: [contentIndexPackFixture(), contentIndexPackFixture({ id: "terms-pack", acceptance: { summary: "Community license", documents: [] } })],
    };

    const listed = await call(dependencies, "content", { action: "list" });

    expect(listed.ok && listed.data).toMatchObject({ packs: [{ id: "indexed-sax" }, { id: "terms-pack", termsToAccept: true }] });
    expect(errorOf(await call(dependencies, "content", { action: "install", pack: "terms-pack" }))).toContain("on the Content page");

    const installed = await call(dependencies, "content", { action: "install", pack: "indexed-sax" });

    expect(installed.ok && installed.data).toMatchObject({ license: { id: "CC-BY-4.0", url: "https://creativecommons.org/licenses/by/4.0/" } });
    expect(services.installs).toEqual(["indexed-sax"]);

    services.installedPacks = [contentPackFixture({ id: "indexed-sax", revision: "a".repeat(64) })];
    expect((await call(dependencies, "content", { action: "update", pack: "indexed-sax" })).ok && services.installs.length).toBe(1);
  });
});
