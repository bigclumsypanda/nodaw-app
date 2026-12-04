import { describe, expect, it } from "vitest";

import { AgentToolSetFactory } from "@/Application/Agents/Tools/AgentToolSetFactory";
import { GearAssigner } from "@/Application/Gear/Models/GearAssigner";
import { GearLibrary } from "@/Application/Gear/Models/GearLibrary";
import { GearNames } from "@/Application/Gear/Models/GearNames";
import { PreferencesServiceFactory } from "@/Application/Preferences/Models/PreferencesServiceFactory";
import { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import { ProjectReferenceAssets } from "@/Application/Projects/ProjectFiles/Models/ProjectReferenceAssets";
import { FakeGearLibraryPort } from "@test/Fakes/FakeGearLibraryPort";
import { memoryPreferenceRepository } from "@test/Fakes/FakeMcpServerController";
import { gearEntry } from "@test/Fakes/GearEntryFixture";
import { InMemoryProjectFilePort } from "@test/Fakes/InMemoryProjectFilePort";
import { InMemoryProjectRecoveryPort } from "@test/Fakes/InMemoryProjectRecoveryPort";
import { SongScores } from "@test/SongScores";

const FOLDER = "/docs/NoDAW/Amps";
const id = (base: string, file: string): string => `${base}-${GearNames.pathTag(`${FOLDER}/${file}`)}`;
const PLEXI = id("amp/plexi-crunch", "Plexi Crunch.nam");
const V30 = id("cab/v30-sm57", "V30 SM57.wav");
const BROKEN = id("amp/broken", "Broken.nam");

async function fixture()
{
  const files = new ProjectFileService(new InMemoryProjectFilePort(), new InMemoryProjectRecoveryPort());
  const registered: string[] = [];

  const port = new FakeGearLibraryPort({
    [FOLDER]: [
      gearEntry("amp", `${FOLDER}/Plexi Crunch.nam`),
      gearEntry("cab", `${FOLDER}/V30 SM57.wav`),
      gearEntry("amp", `${FOLDER}/Broken.nam`),
      gearEntry("amp", `${FOLDER}/Twin/Clean.nam`),
      gearEntry("amp", `${FOLDER}/Vox/Clean.nam`),
      ...["Lead", "Rhythm", "Bass"].map((name) => gearEntry("amp", `${FOLDER}/Stack/${name}.nam`)),
    ],
  }, {
    [`${FOLDER}/Plexi Crunch.nam`]: new Uint8Array([1]),
    [`${FOLDER}/V30 SM57.wav`]: new Uint8Array([2]),
    [`${FOLDER}/Broken.nam`]: new Uint8Array([3]),
    [`${FOLDER}/Twin/Clean.nam`]: new Uint8Array([4]),
    [`${FOLDER}/Vox/Clean.nam`]: new Uint8Array([5]),
    [`${FOLDER}/Stack/Lead.nam`]: new Uint8Array([6]),
    [`${FOLDER}/Stack/Rhythm.nam`]: new Uint8Array([7]),
    [`${FOLDER}/Stack/Bass.nam`]: new Uint8Array([8]),
  });

  const library = new GearLibrary(port, PreferencesServiceFactory.create(memoryPreferenceRepository()), () => []);

  files.assets.setSampleRegistrar({
    register: (samples) => {
      registered.push(...samples.map((sample) => sample.name));

      return Promise.resolve(samples.filter((sample) => sample.name.includes("broken")).map((sample) => ({ name: sample.name, reason: "not a NAM capture" })));
    },
    release: () => Promise.resolve(),
  });

  files.createProject("Amps");
  files.update(SongScores.with(files, 'song tempo=120\nform A:1\ntrack gtr sound=synth/warm-pad role=lead\ntrack keys sound=synth/warm-pad role=keys\ngtr A notes "c4:1/2"\n'), "seed", "score");
  await library.start();

  const tools = AgentToolSetFactory.create({ projectFiles: files, gear: { library, assigner: new GearAssigner(files, (item) => library.bytes(item)) } });
  const call = (name: string, input: Record<string, unknown>) => tools.find((tool) => tool.name === name)!.handle(input, { contextKey: "test", isCurrent: () => true });

  return { files, registered, call };
}

describe("amp captures and cabinet IRs in the music tools", () => {
  it("ranks captures by the words they hold when none holds every word, and lists the whole library on its shelves", async () => {
    const { call } = await fixture();
    const found = await call("find_sounds", { source: "amp", query: "plexi crunch metal" });
    const data = found as { summary: string; data: { amp: { id: string }[]; guidance: string } };

    expect(data.data.amp[0]?.id).toBe(PLEXI);
    expect(data.summary).toContain("closest by words");
    expect(data.data.guidance).not.toContain("library is empty");
    expect(((await call("find_sounds", { source: "amp", query: "zzz" })) as { data: { guidance: string } }).data.guidance).toContain("browse_sounds path=amp");

    const shelf = await call("browse_sounds", { path: "amp", limit: 4 });
    const listing = (shelf as { data: { total: number; sounds: { source: string }[]; next: number | null } }).data;

    expect(listing.total).toBe(7);
    expect(listing.sounds).toHaveLength(4);
    expect(listing.sounds[0]?.source).toBe("amp capture");
    expect(listing.next).toBe(4);
  });

  it("find_sounds lists the user's captures, and set_sound adds one to the project and the track", async () => {
    const { files, registered, call } = await fixture();
    const found = await call("find_sounds", { source: "amp", query: "plexi" });

    expect((found as { data: { amp: { id: string }[] } }).data.amp.map((item) => item.id)).toEqual([PLEXI]);

    const outcome = await call("set_sound", { revision: files.scores.revision, sounds: [{ track: "gtr", amp: PLEXI, cab: V30 }] });
    const score = files.activeSong().score;

    expect(outcome.ok).toBe(true);
    expect(score).toMatch(/^amp plexi-crunch = amp-[0-9a-f]{8}-plexi-crunch\.nam$/mu);
    expect(score).toMatch(/^cab v30-sm57 = cab-[0-9a-f]{8}-v30-sm57\.wav$/mu);
    expect(score).toContain("track gtr sound=synth/warm-pad role=lead amp=plexi-crunch cab=v30-sm57");
    expect(registered).toHaveLength(2);

    const declared = ProjectReferenceAssets.referencedBy(files.get());

    expect(files.assets.toRequest(declared)?.samples.map((sample) => sample.name)).toEqual(registered);

    const cleared = await call("set_sound", { revision: files.scores.revision, sounds: [{ track: "gtr", amp: "default", cab: "none" }] });

    expect(cleared.ok).toBe(true);
    expect(files.activeSong().score).toContain("track gtr sound=synth/warm-pad role=lead cab=none");
    expect(files.activeSong().score).not.toMatch(/^(amp|cab) /mu);
    expect(files.assets.toRequest(ProjectReferenceAssets.referencedBy(files.get()))?.samples ?? []).toEqual([]);
  });

  it("gives two files with one name their own aliases in one batch", async () => {
    const { files, call } = await fixture();
    const twin = (await call("find_sounds", { source: "amp", query: "clean" })) as { data: { amp: { id: string }[] } };
    const [first, second] = twin.data.amp.map((item) => item.id);
    const outcome = await call("set_sound", { revision: files.scores.revision, sounds: [{ track: "gtr", amp: first }, { track: "keys", amp: second }] });
    const score = files.activeSong().score;

    expect(outcome.ok).toBe(true);
    expect(score.match(/^amp clean(-2)? = /gmu)).toHaveLength(2);
    expect(score).toContain("amp=clean\n");
    expect(score).toContain("amp=clean-2\n");
  });

  it("keeps every file of a big batch: they are declared only once the batch applies", async () => {
    const { files, call } = await fixture();

    files.update(
      SongScores.with(
        files,
        `${files.activeSong().score}track a sound=synth/warm-pad role=lead
track b sound=synth/warm-pad role=lead
track c sound=synth/warm-pad role=lead
`,
      ),
      "tracks",
      "score",
    );

    const clean = (await call("find_sounds", { source: "amp", query: "clean" })) as { data: { amp: { id: string }[] } };
    const stack = ["Lead", "Rhythm", "Bass"].map((name) => id(`amp/${name.toLowerCase()}`, `Stack/${name}.nam`));

    const outcome = await call("set_sound", {
      revision: files.scores.revision,
      sounds: [{ track: "gtr", amp: PLEXI, cab: V30 }, { track: "keys", amp: clean.data.amp[0]!.id }, { track: "a", amp: stack[0] }, { track: "b", amp: stack[1] }, { track: "c", amp: stack[2] }],
    });

    const declared = ProjectReferenceAssets.referencedBy(files.get());

    expect(outcome.ok).toBe(true);
    expect(declared.size).toBe(6);
    expect(files.assets.toRequest(declared)?.samples).toHaveLength(6);
  });

  it("refuses unknown ids with close matches and reports a file the engine refused", async () => {
    const { files, call } = await fixture();
    const unknown = await call("set_sound", { revision: files.scores.revision, sounds: [{ track: "gtr", amp: "amp/plexi" }] });
    const broken = await call("set_sound", { revision: files.scores.revision, sounds: [{ track: "gtr", amp: BROKEN }] });

    expect(unknown).toMatchObject({ ok: false });
    expect((unknown as { error: string }).error).toContain(PLEXI);
    expect((broken as { error: string }).error).toContain("not a NAM capture");
    expect(files.activeSong().score).not.toContain("amp ");

    const mixed = await call("set_sound", { revision: files.scores.revision, sounds: [{ track: "gtr", amp: BROKEN }, { track: "keys", cab: V30 }] });

    expect(mixed.ok).toBe(true);
    expect(JSON.stringify(mixed)).toContain("not a NAM capture");
    expect(files.activeSong().score).toContain("cab=v30-sm57");
  });
});
