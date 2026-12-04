import { describe, expect, it } from "vitest";

import { AgentToolSetFactory } from "@/Application/Agents/Tools/AgentToolSetFactory";
import type { PluginCompileSources } from "@/Application/Audio/Interfaces/PluginCompileSources";
import { RenderPlanCompiler } from "@/Application/Audio/Models/RenderPlanCompiler";
import { ContentCatalog } from "@/Application/Content/Models/ContentCatalog";
import { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import { ExpansionEngine } from "@/Domain/Music/Expansion/Models/ExpansionEngine";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import { contentPackFixture } from "@test/Fakes/ContentPackFixture";
import { InMemoryProjectFilePort } from "@test/Fakes/InMemoryProjectFilePort";
import { InMemoryProjectRecoveryPort } from "@test/Fakes/InMemoryProjectRecoveryPort";
import { SongScores } from "@test/SongScores";

const FELT = contentPackFixture({
  id: "user-felt-piano",
  name: "Felt Piano",
  version: "1",
  hash: "c".repeat(64),
  license: { id: "user-owned", author: "You", source: "" },
  instruments: [{ id: "user-felt-piano/felt", name: "Felt", path: "sfz/felt.sfz", roles: ["keys"], tags: ["user", "felt", "piano"], description: "Felt, from your library Felt Piano.", gainDb: 6 }],
  origin: "user",
  library: { path: "/home/me/Libraries/Felt Piano", format: "decent", missing: false },
});

const SCORE = 'song tempo=120 key=C:major meter=4/4 seed=1 gen=1\nform A:1\ntrack keys sound=synth/e-piano role=keys\nkeys A notes "c4:1/2 e4:1/2"\n';

describe("the user's own libraries in the music tools", () => {
  it("ranks a user library with the recordings, filters it by source=user and locks it with its origin", async () => {
    const service = new ProjectFileService(new InMemoryProjectFilePort(), new InMemoryProjectRecoveryPort());
    const catalog = new ContentCatalog([FELT, contentPackFixture()]);

    service.createProject("Own libraries");
    service.setContentProvider(() => catalog);
    service.update(SongScores.with(service, SCORE), "seed", "test");

    const tools = AgentToolSetFactory.create({ projectFiles: service, content: () => catalog });
    const call = (name: string, input: Record<string, unknown>) => tools.find((tool) => tool.name === name)!.handle(input, { contextKey: "own", isCurrent: () => true });
    const pianos = await call("find_sounds", { query: "piano", role: "keys" });
    const own = await call("find_sounds", { query: "piano", source: "user" });

    expect(pianos.ok ? (pianos.data as { sounds: { id: string; tier: string }[] }).sounds.slice(0, 2) : null).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: "sfz/user-felt-piano/felt", tier: "user" }), expect.objectContaining({ id: "sfz/salamander/grand" })]),
    );

    expect(own.ok ? (own.data as { sounds: { id: string }[] }).sounds.map((sound) => sound.id) : null).toEqual(["sfz/user-felt-piano/felt"]);

    expect((await call("set_sound", { revision: service.scores.revision, sounds: [{ track: "keys", preset: "sfz/user-felt-piano/felt" }] })).ok).toBe(true);
    expect(service.get().dependencies).toEqual([{ id: "user-felt-piano", version: "1", hash: FELT.hash, origin: "user" }]);
  });

  it("plays the role default with a missing-user-library warning elsewhere, or the track's frozen stem", () => {
    const score = ScoreParser.parse({ text: SCORE.replace("synth/e-piano", "sfz/user-felt-piano/felt") });
    const performed = ExpansionEngine.expand(score);
    const present = RenderPlanCompiler.compile({ score, performed, content: new ContentCatalog([FELT]), dependencies: [] });
    const fingerprint = present.plugins.fingerprints.get("keys");

    expect(present.plan.tracks[0]?.instrument.kind).toBe("sfizz");
    expect(fingerprint).toMatch(/^[0-9a-f]+$/u);

    const missing = RenderPlanCompiler.compile({ score, performed, content: ContentCatalog.EMPTY, dependencies: [] });

    expect(missing.warnings).toEqual([expect.objectContaining({ track: "keys", reason: "missing-user-library" })]);

    const plugins: PluginCompileSources = { installed: new Map(), sounds: [], locks: [], frozen: [{ track: "keys", hash: "f".repeat(64), fingerprint: fingerprint ?? "", frames: 48_000 }] };
    const lock = [{ id: FELT.id, version: FELT.version, hash: FELT.hash, origin: "user" as const }];
    const frozen = RenderPlanCompiler.compile({ score, performed, content: ContentCatalog.EMPTY, dependencies: lock, plugins });
    const changed = RenderPlanCompiler.compile({ score, performed, content: ContentCatalog.EMPTY, dependencies: [{ ...lock[0]!, hash: "d".repeat(64) }], plugins });

    expect(frozen.plan.tracks[0]?.instrument).toMatchObject({ kind: "stem", params: { path: `@frozen/${"f".repeat(64)}.wav` } });
    expect(frozen.warnings.map((warning) => warning.reason)).toEqual(["missing-user-library"]);
    expect(frozen.warnings[0]?.message).toContain("frozen stem");
    expect(changed.plan.tracks[0]?.instrument.kind).not.toBe("stem");
  });

  it("plays a user pack whose library folder is gone like a missing one, and the library again once it is back", () => {
    const score = ScoreParser.parse({ text: SCORE.replace("synth/e-piano", "sfz/user-felt-piano/felt") });
    const performed = ExpansionEngine.expand(score);
    const gone = { ...FELT, library: { path: "/media/usb/Felt Piano", format: "decent", missing: true } };
    const unplugged = RenderPlanCompiler.compile({ score, performed, content: new ContentCatalog([gone]), dependencies: [] });
    const located = RenderPlanCompiler.compile({ score, performed, content: new ContentCatalog([FELT]), dependencies: [] });

    expect(unplugged.plan.tracks[0]?.instrument.kind).not.toBe("sfizz");
    expect(unplugged.warnings).toEqual([expect.objectContaining({ track: "keys", reason: "missing-user-library" })]);
    expect(located.plan.tracks[0]?.instrument.kind).toBe("sfizz");
  });

  it("lists the articulations of an imported keyswitched SFZ and plays the palm-mute layer it was split into", async () => {
    const legacy = contentPackFixture({
      id: "user-legacy",
      name: "Legacy",
      version: "1",
      hash: "e".repeat(64),
      license: { id: "user-owned", author: "You", source: "" },
      instruments: [{
        id: "user-legacy/guitar",
        name: "Guitar",
        path: "sfz/guitar.sfz",
        roles: ["lead"],
        tags: ["user", "guitar"],
        description: "Guitar, from your library Legacy.",
        gainDb: 4,
        articulations: { sustain: { path: "sfz/guitar--sustain.sfz", gainDb: 4 }, "palm-mute": { path: "sfz/guitar--palm-mute.sfz", gainDb: 6 } },
        defaultArticulation: "sustain",
        playableRange: [40, 76],
      }],
      origin: "user",
      library: { path: "/home/me/Libraries/Legacy", format: "sfz", missing: false },
    });

    const catalog = new ContentCatalog([legacy]);
    const service = new ProjectFileService(new InMemoryProjectFilePort(), new InMemoryProjectRecoveryPort());

    service.createProject("Legacy");
    service.setContentProvider(() => catalog);
    service.update(SongScores.with(service, SCORE), "seed", "test");

    const tools = AgentToolSetFactory.create({ projectFiles: service, content: () => catalog });
    const found = await tools.find((tool) => tool.name === "find_sounds")!.handle({ query: "guitar", source: "user" }, { contextKey: "legacy", isCurrent: () => true });

    const guitar = found.ok ? (found.data as { sounds: { id: string; articulations?: string[] }[] }).sounds[0] : null;

    expect(guitar?.id).toBe("sfz/user-legacy/guitar");
    expect([...(guitar?.articulations ?? [])].sort()).toEqual(["palm-mute", "sustain"]);

    const score = ScoreParser.parse({ text: SCORE.replace("synth/e-piano", "sfz/user-legacy/guitar").replace('notes "c4:1/2 e4:1/2"', 'notes articulation=palm-mute "C5:1/2 C5:1/2"') });
    const compiled = RenderPlanCompiler.compile({ score, performed: ExpansionEngine.expand(score), content: catalog, dependencies: [] });
    const pitches = compiled.plan.events.flatMap((event) => (event.kind.kind === "noteOn" ? [event.kind.pitch] : []));

    expect((compiled.plan.tracks[0]?.instrument.params as { path: string }).path).toBe("user-legacy/sfz/guitar--palm-mute.sfz");
    expect(pitches).toEqual([72, 72]);
    expect(compiled.warnings).toEqual([]);
  });
});
