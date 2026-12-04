import { describe, expect, it } from "vitest";

import { RenderPlanCompiler } from "@/Application/Audio/Models/RenderPlanCompiler";
import { PluginCatalog } from "@/Application/Plugins/Models/PluginCatalog";
import { PluginSoundService } from "@/Application/Plugins/Models/PluginSoundService";
import { PluginSourcesBuilder } from "@/Application/Plugins/Models/PluginSourcesBuilder";
import type { CapturedPluginSound } from "@/Application/Ports/Interfaces/CapturedPluginSound";
import type { PluginCaptureRequest } from "@/Application/Ports/Interfaces/PluginHostPort";
import { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import { ExpansionEngine } from "@/Domain/Music/Expansion/Models/ExpansionEngine";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import { ProjectSongEdits } from "@/Domain/Project/Models/ProjectSongEdits";
import { InMemoryProjectFilePort } from "@test/Fakes/InMemoryProjectFilePort";
import { InMemoryProjectRecoveryPort } from "@test/Fakes/InMemoryProjectRecoveryPort";
import { TONE_PLUGIN } from "@test/PluginFixtures";
import { SongScores } from "@test/SongScores";

class FakeHost
{
  readonly requests: PluginCaptureRequest[] = [];
  stateless = false;

  capturePluginSound(request: PluginCaptureRequest): Promise<CapturedPluginSound>
  {
    this.requests.push(request);

    const level = request.params?.["1"] ?? 0.25;
    const state = `state-${level}`;
    const sha256 = (level * 1_000).toString(16).padStart(64, "0");

    if (this.stateless) {
      return Promise.resolve({ stateSha256: null, stateBase64: null, params: [{ id: 1, value: level }, { id: 2, value: 0.7 }], infos: [] });
    }

    return Promise.resolve({ stateSha256: sha256, stateBase64: btoa(state), params: [{ id: 1, value: level }], infos: [] });
  }
}

function fixture()
{
  const port = new InMemoryProjectFilePort();
  const files = new ProjectFileService(port, new InMemoryProjectRecoveryPort());
  const catalog = new PluginCatalog();
  const host = new FakeHost();

  catalog.replace([TONE_PLUGIN]);
  files.setPluginProvider(() => catalog.installed());
  files.createProject("Plugins");
  files.update(SongScores.with(files, 'song tempo=120\nform A:1\ntrack lead sound=synth/warm-pad role=lead\nlead A notes "c4:1/2"\n'), "seed", "score");

  return { port, files, catalog, host, service: new PluginSoundService(host, files, catalog) };
}

function planHash(files: ProjectFileService, catalog: PluginCatalog): string
{
  const score = ScoreParser.parse({ text: files.activeSong().score });

  return RenderPlanCompiler.compile({ score, performed: ExpansionEngine.expand(score), dependencies: [], plugins: PluginSourcesBuilder.of(files.current(), files.currentSong(), catalog) }).plan.hash;
}

describe("PluginSoundService", () => {
  it("creates a sound with the track that plays it as one Undo step and locks the plugin", async () => {
    const { files, host, service } = fixture();
    const created = await service.create({ slug: "tone", name: "warm", pluginId: TONE_PLUGIN.id, origin: { file: null, key: "quiet" }, params: {} });
    const outcome = service.commit(created, [{ kind: "setPlugin", slug: "tone", id: TONE_PLUGIN.id }, { kind: "setTrack", track: "lead", sound: "plugin/tone/warm" }]);

    expect(outcome.ok).toBe(true);
    expect(host.requests[0]).toMatchObject({ file: TONE_PLUGIN.file, origin: { key: "quiet" } });
    expect(files.get().pluginSounds).toEqual([created.sound]);
    expect(files.get().plugins.map((lock) => lock.id)).toEqual([TONE_PLUGIN.id]);
    expect(files.assets.pluginStates.has(created.sound.stateSha256 ?? "")).toBe(true);

    files.undo();

    expect(files.get().pluginSounds).toEqual([]);
    expect(files.activeSong().score).not.toContain("plugin/tone/warm");
  });

  it("captures each accepted change as a new snapshot; Undo and Redo move between them", async () => {
    const { files, service } = fixture();
    const first = await service.create({ slug: "tone", name: "warm", pluginId: TONE_PLUGIN.id, origin: { file: null, key: "quiet" }, params: {} });

    service.commit(first, [{ kind: "setPlugin", slug: "tone", id: TONE_PLUGIN.id }, { kind: "setTrack", track: "lead", sound: "plugin/tone/warm" }]);

    const changed = await service.change(first.sound, { "1": 0.6 });

    service.commit(changed);

    const state = (): string | null | undefined => files.get().pluginSounds[0]?.stateSha256;

    expect(changed.sound.stateSha256).not.toBe(first.sound.stateSha256);
    expect(state()).toBe(changed.sound.stateSha256);
    files.undo();
    expect(state()).toBe(first.sound.stateSha256);
    files.redo();
    expect(state()).toBe(changed.sound.stateSha256);
  });

  it("saves and reopens to the same plan, writing only the referenced snapshot", async () => {
    const { port, files, catalog, service } = fixture();
    const first = await service.create({ slug: "tone", name: "warm", pluginId: TONE_PLUGIN.id, origin: { file: null, key: "quiet" }, params: {} });

    service.commit(first, [{ kind: "setPlugin", slug: "tone", id: TONE_PLUGIN.id }, { kind: "setTrack", track: "lead", sound: "plugin/tone/warm" }]);

    const changed = await service.change(first.sound, { "1": 0.6 });

    service.commit(changed);
    files.update(ProjectSongEdits.withFrozen(files.get(), files.activeSong().id, [{ track: "lead", hash: "c".repeat(64), fingerprint: "ab", frames: 48_000 }], ""), "freeze", "plugin-freeze");

    const before = planHash(files, catalog);

    await files.saveProjectAs();

    const saved = port.assetsFor("/mem/project.nodaw");

    expect(saved?.pluginStates?.map((state) => state.name)).toEqual([`${changed.sound.stateSha256 ?? ""}.state`]);
    expect(saved?.frozen).toEqual([{ hash: "c".repeat(64) }]);

    await files.openProject("/mem/project.nodaw");

    expect(files.get().pluginSounds).toEqual([changed.sound]);
    expect(files.assets.pluginStates.has(changed.sound.stateSha256 ?? "")).toBe(true);
    expect(planHash(files, catalog)).toBe(before);
  });

  it("keeps every captured value of a plugin without state, so the sound needs no origin preset", async () => {
    const { host, service } = fixture();

    host.stateless = true;

    const created = await service.create({ slug: "tone", name: "warm", pluginId: TONE_PLUGIN.id, origin: { file: null, key: "quiet" }, params: {} });

    expect(created.limited).toBe(true);
    expect(created.sound.params).toEqual({ "1": 0.25, "2": 0.7 });
  });

  it("stores and commits nothing when another project opened while the plugin was captured", async () => {
    const { files, service } = fixture();
    const pending = service.create({ slug: "tone", name: "warm", pluginId: TONE_PLUGIN.id, origin: { file: null, key: "quiet" }, params: {} });

    files.createProject("Other");

    await expect(pending).rejects.toThrow("The project or its song changed");
    expect(files.assets.pluginStates.has((0.25 * 1_000).toString(16).padStart(64, "0"))).toBe(false);

    const created = await service.create({ slug: "tone", name: "warm", pluginId: TONE_PLUGIN.id, origin: { file: null, key: "quiet" }, params: {} });

    files.createProject("Third");

    expect(() => service.commit(created)).toThrow("The project or its song changed");
    expect(files.get().pluginSounds).toEqual([]);
  });
});
