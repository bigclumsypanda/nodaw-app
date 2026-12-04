import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ProjectRecoveryPort } from "@/Application/Ports/Interfaces/ProjectRecoveryPort";
import { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import type { ProjectRecoveryMeta } from "@/Application/Projects/Recovery/Interfaces/ProjectRecoveryMeta";
import type { ProjectRecoverySnapshotInput } from "@/Application/Projects/Recovery/Interfaces/ProjectRecoverySnapshotInput";
import type { ProjectFile } from "@/Domain/Project/Interfaces/ProjectFile";
import { ProjectFileFactory } from "@/Domain/Project/Models/ProjectFileFactory";

import { InMemoryProjectFilePort } from "@test/Fakes/InMemoryProjectFilePort";
import { SongScores } from "@test/SongScores";

function deferred<T>(): { readonly promise: Promise<T>; readonly resolve: (value: T) => void }
{
  let resolve: (value: T) => void = () => {
    throw new Error("promise not initialized");
  };

  const promise = new Promise<T>((complete) => {
    resolve = complete;
  });

  return { promise, resolve };
}

function fixture()
{
  const disk = new InMemoryProjectFilePort();
  const snapshots = new Map<string, { project: ProjectFile; meta: ProjectRecoveryMeta }>();

  const write = vi.fn((input: ProjectRecoverySnapshotInput): Promise<void> => {
    snapshots.set(input.project.id, {
      project: input.project,
      meta: {
        schema: 1,
        projectId: input.project.id,
        projectName: input.project.name,
        canonicalPath: input.canonicalPath,
        revision: input.revision,
        persistedRevision: input.persistedRevision,
        snapshotAt: new Date().toISOString(),
      },
    });

    return Promise.resolve();
  });

  const recovery: ProjectRecoveryPort = {
    writeProjectRecovery: write,
    openProjectRecovery(projectId)
    {
      const snapshot = snapshots.get(projectId);

      return snapshot === undefined ? Promise.reject(new Error("missing snapshot")) : Promise.resolve(snapshot);
    },
    listProjectRecovery: () => Promise.resolve({ records: [...snapshots.values()].map((snapshot) => snapshot.meta), diagnostics: [] }),
    retireProjectRecovery(projectId, revision)
    {
      if ((snapshots.get(projectId)?.meta.revision ?? 0) <= revision) {
        snapshots.delete(projectId);
      }

      return Promise.resolve();
    },
    deleteProjectRecovery(projectId)
    {
      snapshots.delete(projectId);

      return Promise.resolve();
    },
    runProjectRecoveryRetention: () => Promise.resolve({ removed: 0, remaining: snapshots.size }),
  };

  const service = new ProjectFileService(disk, recovery);

  return { disk, recovery, service, snapshots, write };
}

describe("ProjectFileService", () => {
  beforeEach(() => vi.useFakeTimers());

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
  });

  it("flushes unsaved work to recovery and keeps metadata Undo/Redo", async () => {
    const { service, snapshots } = fixture();
    const project = service.createProject("Sketch");
    service.update({ ...project, name: "Second sketch" }, "Rename", "project");
    service.undo();
    expect(service.get().name).toBe("Sketch");
    service.redo();
    expect(service.get().name).toBe("Second sketch");
    await service.flush();
    expect(snapshots.get(project.id)?.meta).toMatchObject({ revision: 4, persistedRevision: 0, canonicalPath: null });
    expect(service.status()).toBe("unsaved");
    service.dispose();
  });

  it("closes the project and keeps never-saved work in recovery", async () => {
    const { service, snapshots } = fixture();
    const project = service.createProject("Closing sketch");
    const listener = vi.fn();

    service.subscribe(listener);
    await service.closeProject();

    expect(service.current()).toBeNull();
    expect(service.canonicalPath()).toBeNull();
    expect(snapshots.has(project.id)).toBe(true);
    expect(listener).toHaveBeenCalled();
    service.dispose();
  });

  it("preserves identity on Save As, retires recovery and reopens portable guidance", async () => {
    const { service, disk, snapshots } = fixture();
    const project = service.createProject("Sketch");
    service.update({ ...project, agentConfiguration: { ...project.agentConfiguration, instructions: { markdown: "Use soft percussion", enabled: true, updatedAt: null } } }, "Instructions", "project");
    await service.flush();
    expect(snapshots.has(project.id)).toBe(true);
    await expect(service.saveProjectAs()).resolves.toBe(true);
    expect(service.get().id).toBe(project.id);
    expect(service.canonicalPath()).toBe("/mem/project.nodaw");
    expect(service.status()).toBe("saved");
    expect(snapshots.has(project.id)).toBe(false);
    await service.openProject("/mem/project.nodaw");
    expect(service.get().agentConfiguration.instructions.markdown).toBe("Use soft percussion");
    disk.nextPickedPath = "/mem/copy.nodaw";
    await service.saveProjectAs();
    expect(service.get().id).toBe(project.id);
    expect(service.canonicalPath()).toBe("/mem/copy.nodaw");
    service.dispose();
  });

  it("loads sounds/ recipes into the asset store on open", async () => {
    const { service } = fixture();
    service.createProject("Sketch");
    service.assets.setSound("blip", "osc sine level=0.8 | gain level=0.9");
    await service.saveProjectAs();
    await service.openProject("/mem/project.nodaw");
    expect(service.assets.soundTexts().get("blip")).toBe("osc sine level=0.8 | gain level=0.9");
    service.dispose();
  });

  it("saves the reference recording the score points at and reopens it", async () => {
    const { service, disk } = fixture();

    service.createProject("Sketch");
    const bands = Array.from({ length: 30 }, () => -20).join(",");

    service.assets.addSample("reference-0a1b2c3d.mp3", new Uint8Array([0x49, 0x44, 0x33, 1]));
    service.assets.addSample("reference-99999999.mp3", new Uint8Array([0x49, 0x44, 0x33, 2]));

    service.update(
      SongScores.with(
        service,
        `song tempo=120 key=C:major meter=4/4 swing=0 seed=1 gen=1\nform A:1\nreference club asset=reference-0a1b2c3d.mp3 lufs=-9 lra=4 crest=8 width=0.2 bands=${bands}\nmaster reference=club\n`,
      ),
      "score",
      "test",
    );

    await service.saveProjectAs();

    expect(disk.assetsFor("/mem/project.nodaw")?.samples.map((sample) => sample.name)).toEqual(["reference-0a1b2c3d.mp3"]);

    await service.openProject("/mem/project.nodaw");
    expect([...(service.assets.sample("reference-0a1b2c3d.mp3") ?? [])]).toEqual([0x49, 0x44, 0x33, 1]);
    expect(service.assets.sample("reference-99999999.mp3")).toBeUndefined();
    service.dispose();
  });

  it("keeps the current state when Save As is canceled", async () => {
    const { service, disk } = fixture();
    const project = service.createProject();
    disk.nextPickedPath = null;
    await expect(service.saveProjectAs()).resolves.toBe(false);
    expect(service.current()).toBe(project);
    expect(service.canonicalPath()).toBeNull();
    expect(service.persistedRevision).toBe(0);
    service.dispose();
  });

  it("never marks edits made during a save as persisted", async () => {
    const { service, disk } = fixture();
    const project = service.createProject();
    const commit = disk.saveProjectFile.bind(disk);
    const gate = deferred<void>();
    const entered = deferred<void>();

    vi.spyOn(disk, "saveProjectFile").mockImplementation(async (request) => {
      entered.resolve(undefined);
      await gate.promise;

      return commit(request);
    });

    const saving = service.saveProjectAs();
    await entered.promise;
    service.update({ ...project, name: "Edit during save" }, "Rename", "project");
    gate.resolve(undefined);
    await saving;
    expect(service.persistedRevision).toBe(1);
    expect(service.revision).toBe(2);
    expect((await disk.openProjectFile("/mem/project.nodaw")).project.name).toBe(project.name);
    await service.flush();
    expect((await disk.openProjectFile("/mem/project.nodaw")).project.name).toBe("Edit during save");
    expect(service.status()).toBe("saved");
    service.dispose();
  });

  it("pauses autosave on external conflicts and preserves a recovery snapshot", async () => {
    const { service, disk, snapshots } = fixture();
    const project = service.createProject();
    await service.saveProjectAs();
    disk.seed("/mem/project.nodaw", { ...project, name: "External version" });
    service.update({ ...project, name: "Local edit" }, "Rename", "project");
    await expect(service.saveProject()).rejects.toThrow("external conflict");
    await service.flush();
    expect(service.status()).toBe("external-conflict");
    expect(snapshots.get(project.id)?.project.name).toBe("Local edit");
    expect((await disk.openProjectFile("/mem/project.nodaw")).project.name).toBe("External version");
    disk.nextPickedPath = "/mem/recovered.nodaw";
    await service.saveProjectAs();
    expect(service.status()).toBe("saved");
    service.dispose();
  });

  it("restores recovery as unsaved even when it records an existing canonical path", async () => {
    const { service, recovery } = fixture();
    const project = ProjectFileFactory.create({ name: "Recovered" });
    await recovery.writeProjectRecovery({ project, canonicalPath: "/mem/original.nodaw", revision: 5, persistedRevision: 2 });
    await service.restoreRecovery(project.id);
    expect(service.get().id).toBe(project.id);
    expect(service.canonicalPath()).toBeNull();
    await expect(service.saveProject()).rejects.toThrow("Save As");
    service.dispose();
  });

  it("surfaces failed recovery writes when flushing unsaved work", async () => {
    const { service, write } = fixture();
    write.mockRejectedValue(new Error("disk full"));
    service.createProject();
    await expect(service.flush()).rejects.toThrow("disk full");
    service.dispose();
  });

  it("ignores a Save As dialog completed after the project was replaced", async () => {
    const { service, disk } = fixture();
    const picked = deferred<{ path: string } | null>();
    vi.spyOn(disk, "pickSaveProjectFile").mockReturnValue(picked.promise);
    service.createProject("First");
    const saving = service.saveProjectAs();
    const second = service.createProject("Second");
    picked.resolve({ path: "/mem/first.nodaw" });
    await expect(saving).resolves.toBe(false);
    expect(service.current()).toBe(second);
    await expect(disk.openProjectFile("/mem/first.nodaw")).rejects.toThrow("no stored project");
    service.dispose();
  });
});
