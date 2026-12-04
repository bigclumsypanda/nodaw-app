import { describe, expect, it } from "vitest";

import type { PluginLibraryRepositoryLike } from "@/Application/Plugins/Interfaces/PluginLibraryRepositoryLike";
import type { PluginLibrarySound } from "@/Application/Plugins/Interfaces/PluginLibrarySound";
import { PluginSoundLibrary } from "@/Application/Plugins/Models/PluginSoundLibrary";
import type { PluginArticulationMap } from "@/Domain/Project/Types/PluginArticulationMap";
import { WARM_TONE } from "@test/PluginFixtures";

class FakeRepository implements PluginLibraryRepositoryLike
{
  readonly rows = new Map<string, PluginLibrarySound>();
  unreadableState: string | null = null;

  load(): Promise<{ readonly sounds: readonly PluginLibrarySound[]; readonly maps: ReadonlyMap<string, PluginArticulationMap> }>
  {
    return Promise.resolve({ sounds: [...this.rows.values()], maps: new Map() });
  }

  put(sound: PluginLibrarySound): Promise<void>
  {
    this.rows.set(sound.id, sound);

    return Promise.resolve();
  }

  remove(id: string): Promise<void>
  {
    this.rows.delete(id);

    return Promise.resolve();
  }

  stateHashes(): Promise<readonly string[]>
  {
    return Promise.resolve([...[...this.rows.values()].flatMap((sound) => (sound.stateSha256 === null ? [] : [sound.stateSha256])), ...(this.unreadableState === null ? [] : [this.unreadableState])]);
  }

  putMap(): Promise<void>
  {
    return Promise.resolve();
  }
}

function library()
{
  const repository = new FakeRepository();
  const pruned: string[][] = [];

  const host = {
    keepLibraryState: (): Promise<void> => Promise.resolve(),
    pruneLibraryStates: (keep: readonly string[]): Promise<void> => {
      pruned.push([...keep]);

      return Promise.resolve();
    },
  };

  return { repository, pruned, library: new PluginSoundLibrary(repository, host) };
}

const save = (target: PluginSoundLibrary, name: string, state: string | null = WARM_TONE.stateSha256) =>
  target.save({ sound: { ...WARM_TONE, stateSha256: state }, pluginName: "Test Tone", name, description: "", macros: [] });

describe("PluginSoundLibrary", () => {
  it("gives every name its own id and replaces a sound saved again under its name", async () => {
    const { library: sounds } = library();

    expect((await save(sounds, "Warm Pad!")).id).toBe("warm-pad");
    expect((await save(sounds, "warm pad?")).id).toBe("warm-pad-2");
    expect((await save(sounds, "Тёплый пэд")).id).toBe("sound");
    expect((await save(sounds, "Crème\tBrûlée")).name).toBe("Crème Brûlée");
    expect((await save(sounds, "WARM PAD!", "b".repeat(64))).id).toBe("warm-pad");
    expect(sounds.all()).toHaveLength(4);
  });

  it("finds a sound by the singular of a word and by a word inside a library's compound name", async () => {
    const { library: sounds } = library();

    await save(sounds, "Celli Sustain");
    await save(sounds, "jRhodes3d St");
    await save(sounds, "Felt Piano");

    expect(sounds.search("cellos").map((sound) => sound.name)).toEqual(["Celli Sustain"]);
    expect(sounds.search("rhodes").map((sound) => sound.name)).toEqual(["jRhodes3d St"]);
    expect(sounds.search("pianos").map((sound) => sound.name)).toEqual(["Felt Piano"]);
  });

  it("keeps every state a stored sound names, also one it could not read, and drops a replaced one", async () => {
    const { repository, pruned, library: sounds } = library();

    repository.unreadableState = "c".repeat(64);
    await save(sounds, "One", "a".repeat(64));
    await save(sounds, "Two", "b".repeat(64));
    await save(sounds, "One", "d".repeat(64));

    expect(pruned.at(-1)?.sort()).toEqual(["b".repeat(64), "c".repeat(64), "d".repeat(64)]);

    await sounds.remove("two");

    expect(pruned.at(-1)?.sort()).toEqual(["c".repeat(64), "d".repeat(64)]);
  });

  it("refuses a map a save would refuse", async () => {
    const { library: sounds } = library();
    const broken = { articulations: { tremolo: { title: "x".repeat(65), outputs: [] } }, defaultName: null, source: "manual" } as const;

    await expect(sounds.save({ sound: { ...WARM_TONE, articulations: broken }, pluginName: "Test Tone", name: "Broken", description: "", macros: [] })).rejects.toThrow(/title/u);
  });

  it("an import replaces only the sound of its own source and numbers a name another sound has", async () => {
    const { pruned, library: sounds } = library();
    const imported = (name: string, source: string, state: string) => sounds.save({ sound: { ...WARM_TONE, stateSha256: state }, pluginName: "sfizz", name, description: "", macros: [], source });
    const captured = await save(sounds, "Piano", "a".repeat(64));
    const first = await imported("Piano", "sfz:/Library A/Piano.sfz", "b".repeat(64));
    const second = await imported("piano", "sfz:/Library B/Piano.sfz", "c".repeat(64));
    const long = "L".repeat(70);
    const longOne = await imported(long, "sfz:/One.sfz", "d".repeat(64));
    const longTwo = await imported(`${long}x`, "sfz:/Two.sfz", "e".repeat(64));

    expect([captured.name, first.name, second.name]).toEqual(["Piano", "Piano 2", "piano 3"]);
    expect(longOne.name).toBe("L".repeat(64));
    expect(longTwo.name).toBe(`${"L".repeat(62)} 2`);
    expect(sounds.all()).toHaveLength(5);

    const again = await imported("Piano", "sfz:/Library A/Piano.sfz", "f".repeat(64));

    expect(again).toMatchObject({ id: first.id, name: "Piano 2", stateSha256: "f".repeat(64) });
    expect(sounds.all().find((sound) => sound.id === captured.id)?.stateSha256).toBe("a".repeat(64));
    expect(pruned.at(-1)).not.toContain("b".repeat(64));
    expect(pruned.at(-1)).toContain("a".repeat(64));
  });
});
