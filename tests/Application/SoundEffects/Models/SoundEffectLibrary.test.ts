import { describe, expect, it } from "vitest";

import { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import type { SoundEffect } from "@/Application/SoundEffects/Interfaces/SoundEffect";
import type { SoundEffectRepositoryLike } from "@/Application/SoundEffects/Interfaces/SoundEffectRepositoryLike";
import { ProjectSoundEffects } from "@/Application/SoundEffects/Models/ProjectSoundEffects";
import { SoundEffectLibrary } from "@/Application/SoundEffects/Models/SoundEffectLibrary";
import { SoundEffectNames } from "@/Application/SoundEffects/Models/SoundEffectNames";
import { SoundEffectProjectCopy } from "@/Application/SoundEffects/Models/SoundEffectProjectCopy";
import { SoundEffectSongPlacer } from "@/Application/SoundEffects/Models/SoundEffectSongPlacer";
import { SoundEffectVariants } from "@/Application/SoundEffects/Models/SoundEffectVariants";
import { MockNativeBridge } from "@/Infrastructure/Native/Mock/Models/MockNativeBridge";
import { InMemoryProjectFilePort } from "@test/Fakes/InMemoryProjectFilePort";
import { InMemoryProjectRecoveryPort } from "@test/Fakes/InMemoryProjectRecoveryPort";
import { EXAMPLE_SCORE } from "@test/ScoreFixtures";
import { SongScores } from "@test/SongScores";

const ZZFX = "zzfx hit v=1 freq=220 shape=0 a=0.001 decay=0.2 rel=0.05 | env amp a=0.001 d=0.3 s=0 r=0.05 -> amp | vary hit.freq range=200..240";
const GENERATED = "generated model=stable-audio-sfx/small-sfx@1.0 seed=7 seconds=2 onset=0 prompt=heavy door slam\nsample s asset=gen-door-1-0a1b2c3d.wav level=1 tune=0 start=0 keytrack=off";

class MemoryRepository implements SoundEffectRepositoryLike
{
  readonly rows = new Map<string, SoundEffect>();

  load(): Promise<readonly SoundEffect[]>
  {
    return Promise.resolve([...this.rows.values()]);
  }

  put(effect: SoundEffect): Promise<void>
  {
    this.rows.set(effect.name, effect);

    return Promise.resolve();
  }

  remove(name: string): Promise<void>
  {
    this.rows.delete(name);

    return Promise.resolve();
  }
}

function project(): ProjectFileService
{
  const service = new ProjectFileService(new InMemoryProjectFilePort(), new InMemoryProjectRecoveryPort());

  service.createProject("Effects");
  service.update(SongScores.with(service, EXAMPLE_SCORE), "seed", "test");

  return service;
}

describe("the sound effect library", () => {
  it("keeps a generated effect's samples with it and lets them go with the last effect that plays them", async () => {
    const bridge = new MockNativeBridge();
    const library = new SoundEffectLibrary(new MemoryRepository(), bridge);

    const door: SoundEffect = {
      name: "door",
      description: "heavy door slam",
      source: { kind: "generated", clips: [{ name: "door-1", text: GENERATED, sample: "gen-door-1-0a1b2c3d.wav" }] },
      createdAt: "",
    };

    await library.save(door, new Map([["gen-door-1-0a1b2c3d.wav", new Uint8Array([1, 2, 3])]]));

    expect(library.list().map((effect) => effect.name)).toEqual(["door"]);
    expect(await library.sample("gen-door-1-0a1b2c3d.wav")).toEqual(new Uint8Array([1, 2, 3]));
    expect(SoundEffectVariants.references(door)).toEqual(["sfx/door-1"]);

    await library.remove("door");

    expect(library.list()).toEqual([]);
    expect(bridge.mockSoundEffectSamples.size).toBe(0);
  });

  it("reads a project's own effects — recipes that make one-shots, generated clips grouped by prompt — and leaves out patches and what the library holds", () => {
    const service = project();

    service.assets.setSound("hit", ZZFX);
    service.assets.setSound("warm-pad", "osc saw level=0.7 | filter lp cutoff=1400 | env amp a=0.4 d=0.6 s=0.5 r=0.6 -> amp");
    service.assets.addSample("gen-door-1-0a1b2c3d.wav", new Uint8Array([1]));
    service.assets.setSound("door-1", GENERATED);

    const effects = ProjectSoundEffects.of(service.assets);

    expect(effects.map((effect) => [effect.name, effect.source.kind])).toEqual([["door", "generated"], ["hit", "recipe"]]);
    expect(effects.find((effect) => effect.name === "door")?.description).toBe("heavy door slam");
    expect(effects.find((effect) => effect.name === "hit")?.source).toMatchObject({ kind: "recipe", seed: 7, count: 4 });

    expect(ProjectSoundEffects.missing(service.assets, [SoundEffectProjectCopy.recipe({ name: "hit", description: "", recipe: ZZFX, seed: 7, count: 4 })]).map((effect) => effect.name)).toEqual([
      "door",
    ]);
  });

  it("copies a library recipe into the project and adds a track that hits once at the start of the song (one Undo step)", async () => {
    const service = project();
    const library = new SoundEffectLibrary(null, null);
    const hit = SoundEffectProjectCopy.recipe({ name: "hit", description: "a hit", recipe: ZZFX, seed: 7, count: 4 });

    expect(await SoundEffectProjectCopy.into(hit, service.assets, library)).toBe(true);
    expect(service.assets.soundTexts().get("hit")).toBe(ZZFX);

    const placed = SoundEffectSongPlacer.place(service, { reference: "sfx/hit@7:2", name: "hit" });
    const score = service.currentSong()?.score ?? "";

    expect(placed).toEqual({ track: "hit" });
    expect(score).toContain("track hit sound=sfx/hit@7:2 role=fx");
    expect(score).toMatch(/hit \S+ notes repeat=off C4@0:1\/4/u);
    expect(SoundEffectSongPlacer.place(service, { reference: "sfx/hit@7:3", name: "hit" })).toEqual({ track: "hit-2" });
  });

  it("names an effect after what it is, numbered past a taken name", () => {
    expect(SoundEffectNames.from("Heavy wooden door slams shut!", new Set())).toBe("heavy-wooden-door-slams");
    expect(SoundEffectNames.from("door", new Set(["door", "door-2"]))).toBe("door-3");
    expect(SoundEffectNames.from("!!!", new Set())).toBe("sound-effect");
  });
});
