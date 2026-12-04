import { describe, expect, it } from "vitest";

import { ProjectAssetStore } from "@/Application/Projects/ProjectFiles/Models/ProjectAssetStore";
import { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import { ProjectReferenceAssets } from "@/Application/Projects/ProjectFiles/Models/ProjectReferenceAssets";
import type { ProjectTakeStemRequest } from "@/Application/Projects/ProjectFiles/Types/ProjectAssetsRequest";
import { InMemoryProjectFilePort } from "@test/Fakes/InMemoryProjectFilePort";
import { InMemoryProjectRecoveryPort } from "@test/Fakes/InMemoryProjectRecoveryPort";

function wav(bytes: number[]): Uint8Array
{
  return new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x41, 0x56, 0x45, ...bytes]);
}

describe("ProjectAssetStore", () => {
  it("does not write a stale save when assets are replaced while take sources resolve", async () => {
    const disk = new InMemoryProjectFilePort();
    const service = new ProjectFileService(disk, new InMemoryProjectRecoveryPort());
    let started: () => void = () => undefined;
    let finish: (sources: readonly ProjectTakeStemRequest[]) => void = () => undefined;

    const resolving = new Promise<void>((resolve) => {
      started = resolve;
    });

    const sources = new Promise<readonly ProjectTakeStemRequest[]>((resolve) => {
      finish = resolve;
    });

    service.createProject("Before replacement");

    service.assets.takeStems.setResolver(() => {
      started();

      return sources;
    });

    const saving = service.saveProjectAs();

    await resolving;
    service.assets.clear();
    finish([]);
    await saving;
    expect(disk.assetsFor("/mem/project.nodaw")).toBeUndefined();
    await expect(disk.openProjectFile("/mem/project.nodaw")).rejects.toThrow("no stored project");
    service.dispose();
  });

  it("builds a save request with base64 binary assets and omits empty bundles", () => {
    const store = new ProjectAssetStore();
    expect(store.toRequest()).toBeUndefined();

    store.setSound("warm pad.sfz", "<region> sample=x.wav");
    store.addSample("piano.wav", wav([1, 2, 3]));
    store.addPinnedRender("song.wav", wav([4, 5]));

    const request = store.toRequest();
    expect(request?.sounds).toEqual([{ name: "warm pad.sfz", text: "<region> sample=x.wav" }]);
    expect(request?.samples[0]?.name).toBe("piano.wav");
    const decoded = Uint8Array.from(atob(request?.samples[0]?.base64 ?? ""), (character) => character.charCodeAt(0));
    expect([...decoded]).toEqual([...wav([1, 2, 3])]);
    expect(store.hasPinnedRender("song.wav")).toBe(true);
    expect(store.pinnedNames).toEqual(["song.wav"]);
  });

  it("rejects pinned renders that are not WAV and clears on demand", () => {
    const store = new ProjectAssetStore();
    expect(() => store.addPinnedRender("song.flac", wav([]))).toThrow();

    store.setSound("x", "y");
    store.clear();
    expect(store.toRequest()).toBeUndefined();
  });

  it("carries assets through a service save and clears them on a new project", async () => {
    const disk = new InMemoryProjectFilePort();
    const service = new ProjectFileService(disk, new InMemoryProjectRecoveryPort());
    service.createProject("Assets");
    service.assets.addPinnedRender("song.wav", wav([9, 8, 7]));

    await service.saveProjectAs();

    const saved = disk.assetsFor("/mem/project.nodaw");
    expect(saved?.pinned[0]?.name).toBe("song.wav");
    const decoded = Uint8Array.from(atob(saved?.pinned[0]?.base64 ?? ""), (character) => character.charCodeAt(0));
    expect([...decoded]).toEqual([...wav([9, 8, 7])]);

    service.createProject("Other");
    expect(service.assets.toRequest()).toBeUndefined();
  });

  it("counts a sound edit as an unsaved revision that a save persists", async () => {
    const disk = new InMemoryProjectFilePort();
    const service = new ProjectFileService(disk, new InMemoryProjectRecoveryPort());
    service.createProject("Recipes");
    await service.saveProjectAs();
    expect(service.status()).toBe("saved");

    const revision = service.revision;

    service.assets.setSound("zap", "osc sine level=0.5");
    expect(service.revision).toBe(revision + 1);
    expect(service.status()).toBe("saving");

    service.assets.setSound("zap", "osc sine level=0.5");
    expect(service.revision).toBe(revision + 1);

    await service.saveProject();
    expect(service.status()).toBe("saved");
    expect(disk.assetsFor("/mem/project.nodaw")?.sounds).toEqual([{ name: "zap", text: "osc sine level=0.5" }]);
    service.dispose();
  });

  it("hands generated samples to the engine before announcing them and saves only the ones a recipe plays", async () => {
    const disk = new InMemoryProjectFilePort();
    const service = new ProjectFileService(disk, new InMemoryProjectRecoveryPort());
    const registered: string[] = [];

    service.assets.setSampleRegistrar({
      register: (samples) => {
        registered.push(...samples.map((sample) => sample.name));

        return Promise.resolve([]);
      },
      release: () => Promise.resolve(),
    });

    service.createProject("Generated");
    await service.assets.addGeneratedSample("gen-door-1-0a1b2c3d.wav", wav([1]));
    await service.assets.addGeneratedSample("gen-door-1-ffffffff.wav", wav([2]));
    service.assets.setSound("door-1", "sample s asset=gen-door-1-0a1b2c3d.wav level=0.5");

    expect(registered).toEqual(["gen-door-1-0a1b2c3d.wav", "gen-door-1-ffffffff.wav"]);
    expect(service.assets.toRequest()?.samples.map((sample) => sample.name)).toEqual(["gen-door-1-0a1b2c3d.wav"]);

    await service.saveProjectAs();
    registered.length = 0;
    await service.openProject("/mem/project.nodaw");

    expect(registered).toEqual(["gen-door-1-0a1b2c3d.wav"]);
    expect(service.assets.registeredSamples().has("gen-door-1-0a1b2c3d.wav")).toBe(true);
    service.dispose();
  });

  it("restores recipes and generated audio from a recovery snapshot", async () => {
    const recovery = new InMemoryProjectRecoveryPort();
    const service = new ProjectFileService(new InMemoryProjectFilePort(), recovery);

    service.createProject("Recovered sounds");
    await service.assets.addGeneratedSample("gen-door-1-0a1b2c3d.wav", wav([5]));
    service.assets.setSound("door-1", "sample s asset=gen-door-1-0a1b2c3d.wav level=0.5");

    const projectId = service.get().id;

    await service.projectRecovery().flushSnapshot(projectId);
    service.createProject("Other");
    await service.restoreRecovery(projectId);

    expect(service.assets.soundTexts().get("door-1")).toContain("gen-door-1-0a1b2c3d.wav");
    expect(service.assets.registeredSamples().has("gen-door-1-0a1b2c3d.wav")).toBe(true);
    expect([...(service.assets.sample("gen-door-1-0a1b2c3d.wav") ?? [])]).toEqual([...wav([5])]);
    service.dispose();
  });

  it("keeps a few unplayed generated clips for putting back and releases the rest and everything on clear", async () => {
    const store = new ProjectAssetStore();
    const released: string[] = [];

    store.setSampleRegistrar({
      register: () => Promise.resolve([]),
      release: (names) => {
        released.push(...names);

        return Promise.resolve();
      },
    });

    for (let index = 0; index < 10; index += 1) {
      await store.addGeneratedSample(`gen-take-${index}.wav`, wav([index]));
    }

    expect(released).toEqual(["gen-take-0.wav", "gen-take-1.wav"]);
    expect(store.sample("gen-take-0.wav")).toBeUndefined();

    const epoch = store.epoch;

    store.clear();

    expect(released).toHaveLength(10);
    expect(store.registeredSamples().size).toBe(0);
    expect(await store.addGeneratedSample("gen-late.wav", wav([1]), epoch)).toBe(false);
  });

  it("keeps and saves a generated sample a scratch clip plays like one a recipe plays", async () => {
    const service = new ProjectFileService(new InMemoryProjectFilePort(), new InMemoryProjectRecoveryPort());

    service.createProject("Scratched");

    const project = service.get();
    const song = project.songs[0]!;
    const scored = { ...project, songs: [{ ...song, score: `${song.score}track scr role=fx\nscr A scratch "baby" sample=asset:gen-take-0.wav\n` }] };
    const referenced = ProjectReferenceAssets.referencedBy(scored);
    const store = new ProjectAssetStore(() => referenced);
    const released: string[] = [];

    store.setSampleRegistrar({ register: () => Promise.resolve([]), release: (names) => (released.push(...names), Promise.resolve()) });

    for (let index = 0; index < 10; index += 1) {
      await store.addGeneratedSample(`gen-take-${index}.wav`, wav([index]));
    }

    expect(referenced.has("gen-take-0.wav")).toBe(true);
    expect(released).not.toContain("gen-take-0.wav");
    expect(store.toRequest(referenced)?.samples.map((sample) => sample.name)).toEqual(["gen-take-0.wav"]);
    service.dispose();
  });

  it("keeps the captures a song declares and a few tried ones for Undo, and releases older ones", async () => {
    const store = new ProjectAssetStore();
    const released: string[] = [];

    store.setSampleRegistrar({ register: () => Promise.resolve([]), release: (names) => Promise.resolve(void released.push(...names)) });

    const names = Array.from({ length: 8 }, (_, index) => `amp-0000000${index}-try.nam`);

    for (const name of names) {
      await store.addGearSample(name, new TextEncoder().encode("{}"));
      store.trimGear(new Set([names[0]!]), name);
    }

    expect(released).toEqual([names[1], names[2]]);
    expect(store.sample(names[0]!)).toBeDefined();
    expect(store.registeredSamples().has(names[7]!)).toBe(true);
  });
});
