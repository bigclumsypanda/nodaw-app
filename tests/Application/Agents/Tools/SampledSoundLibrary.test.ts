import { describe, expect, it } from "vitest";

import { AgentToolSetFactory } from "@/Application/Agents/Tools/AgentToolSetFactory";
import { SoundPresetCatalog } from "@/Application/Audio/Config/SoundPresets";
import { RenderPlanCompiler } from "@/Application/Audio/Models/RenderPlanCompiler";
import { ContentCatalog } from "@/Application/Content/Models/ContentCatalog";
import { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import { ExpansionEngine } from "@/Domain/Music/Expansion/Models/ExpansionEngine";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import { contentIndexPackFixture } from "@test/Fakes/ContentIndexPackFixture";
import { contentPackFixture } from "@test/Fakes/ContentPackFixture";
import { InMemoryProjectFilePort } from "@test/Fakes/InMemoryProjectFilePort";
import { InMemoryProjectRecoveryPort } from "@test/Fakes/InMemoryProjectRecoveryPort";
import { SongScores } from "@test/SongScores";

const VIOLIN_PACK = contentPackFixture({
  id: "test-strings",
  name: "Installed Strings",
  version: "1.2.3",
  instruments: [{
    id: "test-strings/violin",
    name: "Recorded violin",
    path: "violin.sfz",
    roles: ["keys", "lead"],
    tags: ["violin", "acoustic"],
    description: "Real bowed violin, sustained.",
    gainDb: 18.5,
  }],
});

const GM_PACK = contentPackFixture({
  id: "gm-test",
  name: "General MIDI test bank",
  version: "0.2.0",
  instruments: [
    { id: "gm-test/accordion", name: "Accordion", path: "gm.sf2", bank: 0, program: 21, tier: "gm", roles: ["keys"], tags: ["gm", "acoustic"], description: "General MIDI Accordion.", gainDb: 20.9 },
    {
      id: "gm-test/acoustic-grand-piano",
      name: "Acoustic Grand Piano",
      path: "gm.sf2",
      bank: 0,
      program: 0,
      tier: "gm",
      roles: ["keys"],
      tags: ["gm", "piano", "acoustic"],
      description: "General MIDI Acoustic Grand Piano.",
      gainDb: 24.1,
    },
    {
      id: "gm-test/warm-pad",
      name: "Pad 2 (warm)",
      path: "gm.sf2",
      bank: 0,
      program: 89,
      tier: "gm",
      roles: ["pad"],
      tags: ["gm", "synth-pad", "electronic"],
      description: "General MIDI Pad 2 (warm).",
      gainDb: 20,
    },
    {
      id: "gm-test/kit-room",
      name: "Room Kit",
      path: "gm.sf2",
      bank: 128,
      program: 8,
      tier: "gm",
      roles: ["drums"],
      tags: ["gm", "kit"],
      description: "General MIDI Room Kit.",
      gainDb: 22,
      drumMap: { k: { notes: [36] }, s: { notes: [38] }, c: { notes: [49] } },
    },
  ],
});

const SCORE = `song tempo=120 key=C:major meter=4/4 seed=1 gen=1
form A:1
track melody sound=synth/saw-lead role=lead
melody A notes "c4:1/4 e4:1/4"
`;

function setup()
{
  const service = new ProjectFileService(new InMemoryProjectFilePort(), new InMemoryProjectRecoveryPort());
  let catalog = new ContentCatalog([VIOLIN_PACK, GM_PACK, contentPackFixture()]);

  service.createProject("Sample library");
  service.setContentProvider(() => catalog);
  service.update(SongScores.with(service, SCORE), "seed", "test");

  const tools = AgentToolSetFactory.create({ projectFiles: service, content: () => catalog });

  const call = (name: string, input: Record<string, unknown>) => {
    const tool = tools.find((entry) => entry.name === name);

    if (tool === undefined) {
      throw new Error(`Missing ${name}`);
    }

    return tool.handle(input, { contextKey: "sample-library", isCurrent: () => true });
  };

  return {
    service,
    call,
    catalog,
    uninstall: () => {
      catalog = ContentCatalog.EMPTY;
    },
  };
}

describe("Installed sample library through shared chat/MCP tools", () => {
  it("finds a manifest-only instrument, assigns it undoably and compiles its actual path/gain/lock", async () => {
    const { service, call, catalog } = setup();
    const found = await call("find_sounds", { query: "violin", source: "sampled", role: "lead", verbose: true });

    expect(found.ok).toBe(true);
    expect(found.ok ? found.data : null).toMatchObject({ sounds: [{ id: "sfz/test-strings/violin", source: "sampled", pack: "test-strings" }] });

    const assigned = await call("set_sound", { revision: service.scores.revision, sounds: [{ track: "melody", preset: "sfz/test-strings/violin" }] });

    expect(assigned.ok).toBe(true);
    expect(service.get().dependencies).toEqual([{ id: "test-strings", version: "1.2.3", hash: VIOLIN_PACK.hash }]);

    const score = ScoreParser.parse({ text: service.activeSong().score });
    const compiled = RenderPlanCompiler.compile({ score, performed: ExpansionEngine.expand(score), content: catalog, dependencies: service.get().dependencies });
    const voice = compiled.plan.tracks[0]?.instrument;

    expect(voice?.kind).toBe("sfizz");
    expect(voice?.params).toMatchObject({ path: "test-strings/violin.sfz" });
    expect(compiled.warnings).toEqual([]);
    expect(SoundPresetCatalog.resolveWithContent("sfz/test-strings/violin", "lead", catalog).gainDb).toBe(18.5);

    service.undo();

    expect(service.activeSong().score).toBe(SCORE);
    expect(service.get().dependencies).toEqual([]);
  });

  it("ranks recordings first, filters generated sounds and follows library changes without rebinding", async () => {
    const { call, service, uninstall } = setup();
    const piano = await call("find_sounds", { query: "piano", limit: 1 });

    expect(piano.ok ? piano.data : null).toMatchObject({ sounds: [{ id: "sfz/salamander/grand", source: "sampled" }] });

    const electronic = await call("find_sounds", { query: "piano", source: "synth" });

    expect(electronic.ok ? JSON.stringify(electronic.data) : "").not.toContain("sfz/");

    uninstall();

    const missing = await call("find_sounds", { query: "violin", source: "sampled" });

    expect(missing.ok ? missing.data : null).toMatchObject({ sounds: [] });

    const refused = await call("set_sound", { revision: service.scores.revision, sounds: [{ track: "melody", preset: "sfz/test-strings/violin" }] });

    expect(refused.ok).toBe(false);

    const unavailableTrack = await call("write_tracks", { revision: service.scores.revision, tracks: [{ id: "missing", role: "keys", sound: "sfz/test-strings/violin" }] });

    expect(unavailableTrack.ok).toBe(false);
    expect(service.activeSong().score).toBe(SCORE);
  });

  it("uses the installed piano for a new keys track unless an explicit electronic sound is chosen", async () => {
    const { call, service } = setup();
    const written = await call("write_tracks", { revision: service.scores.revision, tracks: [{ id: "piano", role: "keys" }, { id: "electronic", role: "keys", sound: "synth/e-piano" }] });

    expect(written.ok).toBe(true);
    expect(service.activeSong().score).toContain("track piano sound=sfz/salamander/grand role=keys");
    expect(service.activeSong().score).toContain("track electronic sound=synth/e-piano role=keys");
  });

  it("covers missing instruments with the General MIDI tier, ranked after recordings and compiled to the SoundFont player", async () => {
    const { call, service, catalog } = setup();
    const accordion = await call("find_sounds", { query: "accordion", source: "sampled", verbose: true });
    const pianos = await call("find_sounds", { query: "piano", role: "keys" });
    const pads = await call("find_sounds", { query: "warm pad", role: "pad" });

    expect(accordion.ok ? accordion.data : null).toMatchObject({ sounds: [{ id: "sf2/gm-test/accordion", source: "sampled", tier: "gm", pack: "gm-test" }] });
    expect(pianos.ok ? (pianos.data as { sounds: { id: string }[] }).sounds.map((sound) => sound.id).slice(0, 2) : null).toEqual(["sfz/salamander/grand", "sf2/gm-test/acoustic-grand-piano"]);
    expect(pads.ok ? (pads.data as { sounds: { id: string }[] }).sounds[0]?.id : null).toBe("synth/warm-pad");

    const assigned = await call("set_sound", { revision: service.scores.revision, sounds: [{ track: "melody", preset: "sf2/gm-test/accordion" }] });

    expect(assigned.ok).toBe(true);
    expect(service.get().dependencies).toEqual([{ id: "gm-test", version: "0.2.0", hash: GM_PACK.hash }]);

    const score = ScoreParser.parse({ text: service.activeSong().score });
    const compiled = RenderPlanCompiler.compile({ score, performed: ExpansionEngine.expand(score), content: catalog, dependencies: service.get().dependencies });

    expect(compiled.plan.tracks[0]?.instrument).toMatchObject({ kind: "soundfont", params: { path: "gm-test/gm.sf2", bank: 0, program: 21 } });
    expect(compiled.warnings).toEqual([]);

    const kits = await call("find_sounds", { query: "room kit", role: "drums" });

    const kit = kits.ok ? (kits.data as { sounds: Array<{ id: string; lanes?: string }> }).sounds.find((sound) => sound.id === "sf2/gm-test/kit-room") : undefined;

    expect(kit?.lanes).toBe("k s c");
  });

  it("advertises an installable pack that would match and never suggests a pack the user stopped offering", async () => {
    const service = new ProjectFileService(new InMemoryProjectFilePort(), new InMemoryProjectRecoveryPort());
    const catalog = new ContentCatalog([VIOLIN_PACK], { index: [contentIndexPackFixture()], notOffered: [VIOLIN_PACK.id], disabled: [] });

    service.createProject("Offers");

    const find = AgentToolSetFactory.create({ projectFiles: service, content: () => catalog }).find((entry) => entry.name === "find_sounds");
    const sax = await find?.handle({ query: "saxophone" }, { contextKey: "offers", isCurrent: () => true });
    const violin = await find?.handle({ query: "violin", source: "sampled" }, { contextKey: "offers", isCurrent: () => true });

    expect(sax?.ok ? sax.data : null).toMatchObject({ installable: [{ installable: true, pack: "indexed-sax", license: "CC-BY-4.0", downloadMb: 100, instruments: [{ id: "indexed-sax/tenor" }] }] });
    expect(violin?.ok ? violin.data : null).toMatchObject({ sounds: [] });
  });

  it("leaves an instrument the user hid out of suggestions while songs that name it still play it", () => {
    const catalog = new ContentCatalog([VIOLIN_PACK, GM_PACK], { index: [], notOffered: [], disabled: [], hiddenInstruments: ["test-strings/violin"] });
    const found = SoundPresetCatalog.search("", catalog).map((preset) => preset.id);

    expect(found).not.toContain("sfz/test-strings/violin");
    expect(found).toContain("sf2/gm-test/accordion");
    expect(SoundPresetCatalog.resolveWithContent("sfz/test-strings/violin", "lead", catalog).gainDb).toBe(18.5);
  });
});
