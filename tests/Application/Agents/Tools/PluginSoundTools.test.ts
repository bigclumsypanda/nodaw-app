import { describe, expect, it, vi } from "vitest";

import type { AgentSoundInquiry } from "@/Application/Agents/Interfaces/AgentSoundInquiry";
import { AgentInquiries } from "@/Application/Agents/Models/AgentInquiries";
import { SoundShelves } from "@/Application/Agents/Models/SoundShelves";
import { AgentToolSetFactory } from "@/Application/Agents/Tools/AgentToolSetFactory";
import { PluginCatalog } from "@/Application/Plugins/Models/PluginCatalog";
import { PluginIndex } from "@/Application/Plugins/Models/PluginIndex";
import { PluginIndexBuilder } from "@/Application/Plugins/Models/PluginIndexBuilder";
import { PluginParameterEditor } from "@/Application/Plugins/Models/PluginParameterEditor";
import { PluginSoundInspector } from "@/Application/Plugins/Models/PluginSoundInspector";
import { PluginSoundLibrary } from "@/Application/Plugins/Models/PluginSoundLibrary";
import { PluginTrackAssigner } from "@/Application/Plugins/Models/PluginTrackAssigner";
import type { PresetFingerprinter } from "@/Application/Plugins/Models/PresetFingerprinter";
import type { CapturedPluginSound } from "@/Application/Ports/Interfaces/CapturedPluginSound";
import type { PluginCaptureRequest, PluginHostPort } from "@/Application/Ports/Interfaces/PluginHostPort";
import type { PluginScanReport } from "@/Application/Ports/Interfaces/PluginScanReport";
import type { PluginMacroProbe, PluginMacroProbeResult } from "@/Application/Ports/Interfaces/PluginSoundMeasure";
import { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import { InMemoryProjectFilePort } from "@test/Fakes/InMemoryProjectFilePort";
import { InMemoryProjectRecoveryPort } from "@test/Fakes/InMemoryProjectRecoveryPort";
import { TONE_PLUGIN } from "@test/PluginFixtures";
import { TONE_SCAN } from "@test/PluginIndexFixtures";
import { SongScores } from "@test/SongScores";

const HALL_SCAN: PluginScanReport = {
  path: "/plugins/hall.clap",
  plugins: [{
    id: "org.nodaw.test.hall",
    format: "clap",
    name: "Hall",
    vendor: "",
    version: "",
    features: ["audio-effect", "reverb"],
    kind: "effect",
    error: null,
    params: [
      { id: 42, name: "Cutoff", module: "", min: 0, max: 1, default: 0.5, stepped: false, enumerated: false, hidden: false, automatable: true, text: [], value: 0.5, valueText: null },
      { id: 43, name: "Volume", module: "", min: 0, max: 1, default: 0.8, stepped: false, enumerated: false, hidden: false, automatable: true, text: [], value: 0.8, valueText: null },
      { id: 44, name: "Macro 1", module: "", min: 0, max: 1, default: 0, stepped: false, enumerated: false, hidden: false, automatable: true, text: [], value: 0, valueText: null },
    ],
  }],
  presets: [{ name: "Room", file: "/presets/Hall/FX/Room.hall", key: "", pluginIds: ["org.nodaw.test.hall"], features: [], creators: [], description: null }],
};

class FakeToneHost
{
  readonly probed: PluginMacroProbe[][] = [];
  readonly kept = new Map<string, string>();

  keepLibraryState(sha256: string): Promise<void>
  {
    this.kept.set(sha256, btoa(`kept ${sha256.slice(0, 8)}`));

    return Promise.resolve();
  }

  loadLibraryState(sha256: string): Promise<string>
  {
    const base64 = this.kept.get(sha256);

    return base64 === undefined ? Promise.reject(new Error("not kept")) : Promise.resolve(base64);
  }

  pruneLibraryStates(): Promise<void>
  {
    return Promise.resolve();
  }

  capturePluginSound(request: PluginCaptureRequest): Promise<CapturedPluginSound>
  {
    if (request.pluginId === "org.nodaw.test.hall") {
      const read = Object.entries(request.texts ?? {}).map(([id, text]) => [Number(id), Number.parseFloat(text)] as const);

      const values = new Map<number, number>([
        [42, 0.4],
        [43, 0.8],
        ...Object.entries(request.params ?? {}).map(([id, value]) => [Number(id), value] as const),
        ...read.filter(([, value]) => Number.isFinite(value)),
      ]);

      const params = [...values].map(([id, value]) => ({ id, value }));
      const infos = (HALL_SCAN.plugins[0]?.params ?? []).map((info) => ({ ...info, value: values.get(info.id) ?? info.value, valueText: `${values.get(info.id) ?? info.value}` }));
      const unread = read.filter(([, value]) => !Number.isFinite(value)).map(([id]) => id);

      return Promise.resolve({
        stateSha256: `c${params.map((param) => param.value).join("")}`.replace(/[^0-9a-f]/gu, "c").padEnd(64, "c").slice(0, 64),
        stateBase64: btoa("hall"),
        params,
        infos,
        pages: [],
        unread,
      });
    }

    const level = request.params?.["1"] ?? (request.origin?.key === "loud" ? 0.8 : 0.25);
    const cutoff = request.params?.["2"] ?? (Number.parseFloat(request.texts?.["2"] ?? "") || 1_000);

    return Promise.resolve({
      stateSha256: `${request.origin?.key ?? request.stateRef ?? "tone"}`.padEnd(64, "0").replace(/[^0-9a-f]/gu, "a"),
      stateBase64: btoa(`state ${level}`),
      params: [{ id: 1, value: level }, { id: 2, value: cutoff }],
      infos: (TONE_SCAN.plugins[0]?.params ?? []).map((info) => (info.id === 2 ? { ...info, value: cutoff, valueText: `${cutoff} Hz` } : info)),
    });
  }

  pluginMacroAudibility(_source: unknown, probes: readonly PluginMacroProbe[]): Promise<readonly PluginMacroProbeResult[]>
  {
    this.probed.push([...probes]);

    return Promise.resolve(probes.map((probe) => ({ id: probe.id, differenceDb: probe.id === 1 ? 12 : 0.2, audible: probe.id !== 2 })));
  }
}

function fixture(score = 'song tempo=120\nform A:1\ntrack lead sound=synth/warm-pad role=lead\nlead A notes "c4:1/2"\n')
{
  const files = new ProjectFileService(new InMemoryProjectFilePort(), new InMemoryProjectRecoveryPort());
  const catalog = new PluginCatalog();
  const index = new PluginIndex();
  const host = new FakeToneHost();
  const built = PluginIndexBuilder.build([TONE_SCAN, HALL_SCAN]);

  index.replace(built.plugins, built.presets);
  catalog.replace([TONE_PLUGIN, { id: "org.nodaw.test.hall", name: "Hall", vendor: "", version: "", format: "clap", file: HALL_SCAN.path, kind: "effect" }]);
  files.setPluginProvider(() => catalog.installed());
  files.createProject("Plugin tools");
  files.update(SongScores.with(files, score), "seed", "score");

  const library = new PluginSoundLibrary(null, host);
  const tools = AgentToolSetFactory.create({ projectFiles: files, plugins: { catalog, index, host: host as unknown as PluginHostPort, library } });
  const call = (name: string, input: Record<string, unknown>) => tools.find((tool) => tool.name === name)!.handle(input, { contextKey: "test", isCurrent: () => true });

  return { files, host, call, library, services: { catalog, index, host: host as unknown as PluginHostPort, library } };
}

const TONE_MAP = {
  articulations: {
    sustain: { title: "Sustain", outputs: [{ type: "note" as const, key: 24, velocity: 100, channel: 0, hold: false }] },
    "palm-mute": { title: "Palm Mute", outputs: [{ type: "note" as const, key: 25, velocity: 100, channel: 0, hold: false }] },
  },
  defaultName: "sustain",
  source: "vst3" as const,
};

describe("plugin presets in the music tools", () => {
  it("find_sounds lists plugin presets with proposed controls, within one limit, and details one sound as loaded", async () => {
    const { call } = fixture();
    const listed = await call("find_sounds", { source: "plugin", verbose: true });
    const sounds = (listed as { data: { sounds: { id: string; role: string; macros: { name: string; target: string }[] }[] } }).data.sounds;

    expect(sounds.map((sound) => [sound.id, sound.role])).toEqual([["plugin/test-tone/loud", "lead"], ["plugin/test-tone/quiet", "pad"], ["plugin/hall/room", "fx"]]);
    expect(sounds[0]?.macros).toEqual([{ name: "brightness", target: "sound.param:2" }, { name: "level", target: "sound.param:1" }]);
    expect(sounds[2]?.macros[0]?.target).toBe("chain.param:42");

    for (const limit of [1, 2]) {
      const mixed = await call("find_sounds", { limit });

      expect((mixed as { data: { sounds: unknown[] } }).data.sounds).toHaveLength(limit);
    }

    const details = await call("find_sounds", { details: true, sound: "plugin/test-tone/loud" });

    expect(details.ok).toBe(true);
    expect((details as { data: { params: { id: number; value: number }[] } }).data.params.map((param) => [param.id, param.value])).toEqual([[1, 0.8], [2, 1_000], [3, 0]]);
  });

  it("find_sounds details puts the preset it describes next in the measuring queue (the only way for a bridged plugin)", async () => {
    const { files, services } = fixture();
    const measuring = { prioritize: vi.fn() };
    const tools = AgentToolSetFactory.create({ projectFiles: files, plugins: { ...services, measuring: measuring as unknown as PresetFingerprinter } });

    await tools.find((tool) => tool.name === "find_sounds")!.handle({ details: true, sound: "plugin/test-tone/loud" }, { contextKey: "test", isCurrent: () => true });

    expect(measuring.prioritize).toHaveBeenCalledWith(["plugin/test-tone/loud"]);
  });

  it("find_sounds offers a sound the user described before the presets, and set_sound reuses it on another track", async () => {
    const { files, call } = fixture(
      `song tempo=120\nform A:1\nplugin test-tone = ${TONE_PLUGIN.id}\ntrack lead sound=plugin/test-tone/felt role=lead\ntrack keys sound=synth/warm-pad role=pad\nlead A notes "c4:1/2"\n`,
    );

    const felt = {
      slug: "test-tone",
      name: "felt",
      pluginId: TONE_PLUGIN.id,
      pluginVersion: "1.0.0",
      origin: { file: null, key: "quiet" },
      params: { "1": 0.3 },
      stateSha256: null,
      description: "warm felt piano, soft attack",
      articulations: null,
    };

    files.update({ ...files.get(), pluginSounds: [felt] }, "seed", "plugin-sound");

    const found = await call("find_sounds", { source: "plugin", query: "soft felt piano", verbose: true });
    const sounds = (found as { data: { sounds: { id: string; tags: string[]; description: string | null }[] } }).data.sounds;

    expect(sounds[0]).toMatchObject({ id: "plugin/test-tone/felt", tags: ["project"], description: "warm felt piano, soft attack" });

    const outcome = await call("set_sound", { revision: files.scores.revision, sounds: [{ track: "keys", preset: "plugin/test-tone/felt" }] });

    expect(outcome.ok).toBe(true);
    expect(files.activeSong().score).toContain("track keys sound=plugin/test-tone/felt");
    expect(files.get().pluginSounds).toHaveLength(1);
  });

  it("set_sound sets the expression controller of the plugin sound a track plays, one Undo step", async () => {
    const { files, call } = fixture();

    await call("set_sound", { revision: files.scores.revision, sounds: [{ track: "lead", preset: "plugin/test-tone/quiet", expression: { cc: 2 } }] });

    expect(files.get().pluginSounds[0]?.expression).toEqual({ cc: 2, fine: false });

    const fine = await call("set_sound", { revision: files.scores.revision, sounds: [{ track: "lead", expression: { cc: 11, fine: true } }] });

    expect(fine.ok).toBe(true);
    expect(files.get().pluginSounds[0]?.expression).toEqual({ cc: 11, fine: true });

    files.undo();
    expect(files.get().pluginSounds[0]?.expression).toEqual({ cc: 2, fine: false });

    expect((await call("set_sound", { revision: files.scores.revision, sounds: [{ track: "lead", expression: { cc: 40, fine: true } }] })).ok).toBe(false);
  });

  it("set_sound declares the plugin of a project sound another song captured", async () => {
    const { files, call } = fixture();

    await call("set_sound", { revision: files.scores.revision, sounds: [{ track: "lead", preset: "plugin/test-tone/quiet" }] });
    files.songs.create("Other", 'song tempo=120\nform A:1\ntrack keys sound=synth/warm-pad role=keys\nkeys A notes "c4:1/2"\n');

    const outcome = await call("set_sound", { revision: files.scores.revision, sounds: [{ track: "keys", preset: "plugin/test-tone/quiet" }] });

    expect(outcome.ok).toBe(true);
    expect(files.activeSong().score).toContain(`plugin test-tone = ${TONE_PLUGIN.id}`);
    expect(files.activeSong().score).toContain("track keys sound=plugin/test-tone/quiet");
    expect(files.get().pluginSounds).toHaveLength(1);
  });

  it("keeps numbered plugin macros out of the search and asks for names when set_sound binds them", async () => {
    const { call, files } = fixture();
    const listed = await call("find_sounds", { source: "plugin", query: "hall", verbose: true });
    const hall = (listed as { data: { sounds: { macros: { name: string }[]; macrosNote?: string }[] } }).data.sounds[0];

    expect(hall?.macros.map((macro) => macro.name)).not.toContain("macro1");
    expect(hall?.macrosNote).toContain("1 more macros the plugin only numbers");

    const outcome = await call("set_sound", { revision: files.scores.revision, sounds: [{ track: "lead", preset: "plugin/hall/room" }] });

    expect(outcome.ok && JSON.stringify(outcome.data)).toContain("numbered, not named (lead: macro1)");
  });

  it("set_sound captures a preset with its audible macros, and one Undo reverts everything", async () => {
    const { files, host, call } = fixture();
    const before = files.get();
    const revision = files.scores.revision;
    const outcome = await call("set_sound", { revision, sounds: [{ track: "lead", preset: "plugin/test-tone/quiet" }] });

    expect(outcome.ok).toBe(true);
    expect(files.activeSong().score).toContain("plugin test-tone = org.nodaw.test.tone");
    expect(files.activeSong().score).toContain("sound=plugin/test-tone/quiet");
    expect(files.activeSong().score).toMatch(/macro lead\.level = sound\.param:1 range=0\.\.1 default=0\.25/u);
    expect(files.activeSong().score).not.toContain("sound.param:2");
    expect(host.probed[0]?.map((probe) => probe.id)).toEqual([2, 1]);
    expect(files.get().pluginSounds.map((sound) => `${sound.slug}/${sound.name}`)).toEqual(["test-tone/quiet"]);
    expect(files.get().plugins.map((lock) => lock.id)).toEqual([TONE_PLUGIN.id]);

    files.undo();

    expect(files.activeSong().score).toBe(before.songs[0]?.score);
    expect(files.get().pluginSounds).toEqual([]);
  });

  it("set_sound sets a plugin instrument's parameters by name and in its words, with a preset or alone, and its controls start there", async () => {
    const { files, call } = fixture('song tempo=120\nform A:1\ntrack lead sound=synth/warm-pad role=lead\ntrack keys sound=synth/warm-pad role=keys\nlead A notes "c4:1/2"\n');

    const captured = await call("set_sound", { revision: files.scores.revision, sounds: [{ track: "lead", preset: "plugin/test-tone/quiet", params: { Cutoff: "800 Hz", Nope: 1 } }] });

    expect(captured.ok).toBe(true);
    expect(files.get().pluginSounds.find((sound) => sound.name === "quiet")?.params).toEqual({ "2": 800 });

    const reports = (captured as { data: { pluginParams: Array<{ track: string; sound: string; applied: string[]; notApplied: Array<{ param: string }> }> } }).data.pluginParams;

    expect(reports.map((report) => [report.track, report.sound, report.applied, report.notApplied.map((entry) => entry.param)])).toEqual([["lead", "plugin/test-tone/quiet", ["Cutoff: 800 Hz"], [
      "Nope",
    ]]]);

    const quiet = await call("set_sound", { revision: files.scores.revision, sounds: [{ track: "lead", params: { Cutoff: 900, Level: 50 } }] });
    const quietReports = (quiet as { data: { pluginParams: Array<{ notApplied: Array<{ param: string }> }> } }).data.pluginParams;

    expect(quiet.ok).toBe(true);
    expect(files.get().pluginSounds.find((sound) => sound.name === "quiet")?.params).toEqual({ "2": 900 });
    expect(quietReports[0]?.notApplied.map((entry) => entry.param)).toEqual(["Level"]);

    files.undo();
    expect(files.get().pluginSounds.find((sound) => sound.name === "quiet")?.params).toEqual({ "2": 800 });

    const tuned = await call("set_sound", { revision: files.scores.revision, sounds: [{ track: "lead", params: { Level: 0.6 } }] });

    expect(tuned.ok).toBe(true);
    expect(files.get().pluginSounds.find((sound) => sound.name === "quiet")?.params).toEqual({ "1": 0.6, "2": 800 });
    expect(files.activeSong().score).toMatch(/macro lead\.level = sound\.param:1 range=0\.\.1 default=0\.6/u);

    await call("set_sound", { revision: files.scores.revision, sounds: [{ track: "keys", preset: "plugin/test-tone/quiet" }] });
    await call("set_sound", { revision: files.scores.revision, sounds: [{ track: "keys", params: { Level: 0.3 } }] });

    expect(files.activeSong().score).toContain("track keys sound=plugin/test-tone/quiet-2");
    expect(files.get().pluginSounds.find((sound) => sound.name === "quiet")?.params).toEqual({ "1": 0.6, "2": 800 });
    expect(files.get().pluginSounds.find((sound) => sound.name === "quiet-2")?.params).toEqual({ "1": 0.3, "2": 800 });

    await call("set_sound", { revision: files.scores.revision, sounds: [{ track: "lead", preset: "synth/warm-pad" }] });

    const notPlugin = await call("set_sound", { revision: files.scores.revision, sounds: [{ track: "lead", params: { Level: 1 } }] });

    expect(notPlugin.ok).toBe(false);
    expect((notPlugin as { error: string }).error).toContain("plays `synth/warm-pad`");
  });

  it("set_sound starts a new track from a plugin preset when the entry gives its role", async () => {
    const { files, call } = fixture();
    const refused = await call("set_sound", { revision: files.scores.revision, sounds: [{ track: "pad", preset: "plugin/test-tone/quiet" }] });

    expect(refused.ok ? "" : refused.error).toContain("Track `pad` does not exist yet; give its role");

    const outcome = await call("set_sound", { revision: files.scores.revision, sounds: [{ track: "pad", role: "pad", preset: "plugin/test-tone/quiet" }] });

    expect(outcome.ok, outcome.ok ? "" : outcome.error).toBe(true);
    expect(files.activeSong().score).toMatch(/track pad sound=plugin\/test-tone\/quiet role=pad/u);

    const partly = await call("set_sound", { revision: files.scores.revision, sounds: [{ track: "keys", preset: "plugin/test-tone/quiet" }, { track: "pad", preset: "synth/warm-pad" }] });

    expect(partly.ok, partly.ok ? "" : partly.error).toBe(true);
    expect(JSON.stringify(partly)).toContain("Track `keys` does not exist yet");
    expect(files.activeSong().score).toMatch(/track pad sound=synth\/warm-pad role=pad/u);
  });

  it("write_tracks takes a plugin preset as a track's sound and captures it like set_sound", async () => {
    const { files, call } = fixture();
    const outcome = await call("write_tracks", { revision: files.scores.revision, tracks: [{ id: "pad", role: "pad", sound: "plugin/test-tone/quiet" }] });

    expect(outcome.ok, outcome.ok ? "" : outcome.error).toBe(true);
    expect(files.activeSong().score).toContain("plugin test-tone = org.nodaw.test.tone");
    expect(files.activeSong().score).toMatch(/track pad sound=plugin\/test-tone\/quiet role=pad/u);
    expect(files.get().pluginSounds.map((sound) => `${sound.slug}/${sound.name}`)).toEqual(["test-tone/quiet"]);
  });

  it("an effect preset keeps the track's instrument and mix controls, and one batch sees its own changes", async () => {
    const score = [
      "song tempo=120",
      "form A:1",
      "track lead sound=synth/warm-pad role=lead",
      'lead A notes "c4:1/2"',
      "macro lead.brightness = sound.cutoff range=200..8000 default=2000",
      "macro lead.level = mix.level range=-12..6 default=0",
      "",
    ].join("\n");

    const { files, call } = fixture(score);
    const outcome = await call("set_sound", { revision: files.scores.revision, sounds: [{ track: "lead", preset: "plugin/hall/room" }, { track: "lead", preset: "plugin/test-tone/quiet" }] });

    expect(outcome.ok).toBe(true);

    const text = files.activeSong().score;

    expect(text).toContain("chain=plugin/hall/room");
    expect(text).toContain("sound=plugin/test-tone/quiet");
    expect(text).toContain("macro lead.brightness2 = chain.param:42");
    expect(text).toContain("macro lead.level2 = chain.param:43");
    expect(text).toContain("macro lead.level = mix.level");
    expect(text).toContain("macro lead.level3 = sound.param:1");
    expect(text).toContain("macro lead.brightness = sound.cutoff");
  });

  it("reassigning a plugin sound drops the previous sound's parameter controls", async () => {
    const { files, call } = fixture();

    await call("set_sound", { revision: files.scores.revision, sounds: [{ track: "lead", preset: "plugin/test-tone/quiet" }] });
    await call("set_sound", { revision: files.scores.revision, sounds: [{ track: "lead", preset: "plugin/test-tone/loud" }] });
    expect(files.activeSong().score).toContain("macro lead.level = sound.param:1 range=0..1 default=0.8");

    const outcome = await call("set_sound", { revision: files.scores.revision, sounds: [{ track: "lead", preset: "plugin/test-tone/quiet" }] });

    expect(outcome.ok).toBe(true);
    expect(files.activeSong().score).toContain("sound=plugin/test-tone/quiet");
    expect(files.activeSong().score).not.toContain("sound.param:1");
  });

  it("details a project sound by its own state and overrides, even when its reference reads like a preset id", async () => {
    const { files, call } = fixture();

    await call("set_sound", { revision: files.scores.revision, sounds: [{ track: "lead", preset: "plugin/test-tone/quiet" }] });

    const sound = files.get().pluginSounds[0]!;

    files.update({ ...files.get(), pluginSounds: [{ ...sound, params: { "1": 0.6 } }] }, "edit", "plugin-sound");

    const details = await call("find_sounds", { details: true, sound: "plugin/test-tone/quiet" });
    const level = (details as { data: { params: { id: number; value: number; text: string | null }[] } }).data.params.find((param) => param.id === 1);

    expect(level).toMatchObject({ value: 0.6, text: null });
  });

  it("a sound saved to the library is found in another project and copied in with its controls and articulations, as one Undo step", async () => {
    const { files, call, library, host, services } = fixture();

    await call("set_sound", { revision: files.scores.revision, sounds: [{ track: "lead", preset: "plugin/test-tone/loud" }] });

    const captured = { ...files.get().pluginSounds[0]!, articulations: TONE_MAP };
    const score = ScoreParser.parse({ text: files.activeSong().score });

    await library.save({ sound: captured, pluginName: "Test Tone", name: "Ballad Tone", description: "soft tone for ballads", macros: PluginSoundLibrary.macrosOf(score, "lead", false) });

    expect(host.kept.has(captured.stateSha256!)).toBe(true);

    expect(SoundShelves.studio({ plugins: services }, files.get())).toContain(
      "The user's plugin sound library: 1 sound they prepared (`plugin-library/<id>`, first in find_sounds; source=plugin for plugin sounds only) — Test Tone: Ballad Tone.",
    );

    files.createProject("Another song");
    files.update(SongScores.with(files, 'song tempo=120\nform A:1\ntrack gtr sound=synth/warm-pad role=lead\ngtr A notes "d4:1/2"\n'), "seed", "score");

    const found = await call("find_sounds", { source: "plugin", query: "ballads", verbose: true });
    const first = (found as { data: { sounds: { id: string; tags: string[]; articulations?: string[] }[] } }).data.sounds[0];

    expect(first).toMatchObject({ id: "plugin-library/ballad-tone", tags: ["library", "articulations"], articulations: ["sustain", "palm-mute"] });

    const details = await call("find_sounds", { details: true, sound: "plugin-library/ballad-tone" });

    expect((details as { data: { articulations: { name: string; title: string }[] } }).data.articulations).toEqual([{ name: "sustain", title: "Sustain" }, { name: "palm-mute", title: "Palm Mute" }]);

    const before = files.activeSong().score;
    const outcome = await call("set_sound", { revision: files.scores.revision, sounds: [{ track: "gtr", preset: "plugin-library/ballad-tone" }] });

    expect(outcome.ok).toBe(true);
    expect(files.activeSong().score).toContain("plugin test-tone = org.nodaw.test.tone");
    expect(files.activeSong().score).toContain("track gtr sound=plugin/test-tone/ballad-tone");
    expect(files.activeSong().score).toMatch(/macro gtr\.level = sound\.param:1/u);
    expect(files.get().pluginSounds).toEqual([expect.objectContaining({ name: "ballad-tone", stateSha256: captured.stateSha256, articulations: TONE_MAP, description: "soft tone for ballads" })]);
    expect(files.assets.pluginStates.has(captured.stateSha256!)).toBe(true);

    const written = await call("write_tracks", { revision: files.scores.revision, tracks: [{ id: "keys2", role: "keys", sound: "plugin-library/ballad-tone" }] });

    expect(written.ok).toBe(true);
    expect(files.activeSong().score).toContain("track keys2 sound=plugin/test-tone/ballad-tone");
    files.undo();

    const twice = await call("set_sound", {
      revision: files.scores.revision,
      sounds: [{ track: "gtr", preset: "plugin-library/ballad-tone" }, { track: "pad2", role: "pad", preset: "plugin-library/ballad-tone" }],
    });

    expect(twice.ok, twice.ok ? "" : twice.error).toBe(true);
    expect(files.get().pluginSounds.filter((sound) => sound.name === "ballad-tone")).toHaveLength(1);
    files.undo();

    const layered = await call("write_tracks", {
      revision: files.scores.revision,
      tracks: [
        { id: "keys3", role: "keys", sound: "plugin-library/ballad-tone" },
        { id: "keys3/up", layer: { parent: "keys3", level: 2, sound: "plugin-library/ballad-tone" } },
        { id: "keys3/odd", layer: { parent: "keys3", level: 2, sound: "plugin-library/elsewhere" } },
      ],
    });

    const notApplied = (layered as { data: { notApplied?: string[] } }).data.notApplied ?? [];

    expect(layered.ok).toBe(true);
    expect(files.activeSong().score).toMatch(/layer keys3\/up of keys3 level=2\n/u);
    expect(notApplied).toEqual([expect.stringContaining("layer keys3/odd: a library sound plays on a track")]);
    files.undo();

    await call("set_sound", { revision: files.scores.revision, sounds: [{ track: "gtr", preset: "plugin-library/ballad-tone" }] });

    expect(files.get().pluginSounds).toHaveLength(1);

    files.undo();
    files.undo();

    expect(files.activeSong().score).toBe(before);
    expect(files.get().pluginSounds).toEqual([]);
  });

  it("write_tracks leaves out a clip naming a technique the plugin sound does not map, with the names it maps", async () => {
    const { files, call } = fixture();

    await call("set_sound", { revision: files.scores.revision, sounds: [{ track: "lead", preset: "plugin/test-tone/loud" }] });

    const sound = files.get().pluginSounds[0]!;

    files.update({ ...files.get(), pluginSounds: [{ ...sound, articulations: TONE_MAP }] }, "map", "plugin-sound");

    const outcome = await call("write_tracks", {
      revision: files.scores.revision,
      tracks: [
        { id: "lead", clips: [{ section: "A", kind: "notes", pattern: "d4:1/4:palm-mute e4:1/4" }] },
        { id: "lead2", role: "pad", sound: "synth/warm-pad", clips: [{ section: "A", kind: "notes", pattern: "d4:1/4:pizzicato" }] },
        { id: "lead", articulation: "tremolo" },
      ],
    });

    const data = (outcome as { data: { notApplied?: string[] } }).data;

    expect(outcome.ok).toBe(true);
    expect(files.activeSong().score).toContain('lead A notes "d4:1/4:palm-mute e4:1/4"');
    expect(files.activeSong().score).toContain("lead2 A notes d4:1/4:pizzicato");
    expect(data.notApplied).toEqual(["track lead: its plugin sound plugin/test-tone/loud maps no `tremolo` (it maps `sustain`, `palm-mute`); use one of those"]);

    const edited = await call("edit_track", { revision: files.scores.revision, edits: [{ address: "lead@A", set: { pattern: "d4:1/4:tremolo e4:1/4" } }] });

    expect(edited.ok).toBe(false);
    expect(JSON.stringify(edited)).toContain("maps no `tremolo`");
    expect(files.activeSong().score).toContain('lead A notes "d4:1/4:palm-mute e4:1/4"');
  });

  it("a new sound of a plugin starts with the map the user keeps for that plugin", async () => {
    const { files, call, library } = fixture();

    await library.setDefaultMap(TONE_PLUGIN.id, TONE_MAP);
    await call("set_sound", { revision: files.scores.revision, sounds: [{ track: "lead", preset: "plugin/test-tone/quiet" }] });

    expect(files.get().pluginSounds[0]?.articulations).toEqual(TONE_MAP);
  });
});

describe("plugin effects in a track's chain", () => {
  it("lists effect presets only and adds one as the chain's last slot in one Undo step", async () => {
    const { files, services } = fixture('song tempo=120\nform A:1\ntrack lead sound=synth/warm-pad role=lead\nlead A notes "c4:1/2"\nfx lead = comp thr=-18\n');
    const presets = new PluginTrackAssigner(services, files);

    expect(presets.searchEffects("", 10).map((preset) => preset.id)).toEqual(["plugin/hall/room"]);

    await presets.addEffect("lead", "plugin/hall/room");

    const text = files.activeSong().score;

    expect(text).toContain("plugin hall = org.nodaw.test.hall");
    expect(text).toContain("fx lead = comp thr=-18 | plugin hall/room");
    expect(text).not.toContain("chain.param");
    expect(files.get().pluginSounds.map((sound) => `${sound.slug}/${sound.name}`)).toEqual(["hall/room"]);

    files.undo();

    expect(files.activeSong().score).not.toContain("plugin hall");
    expect(files.get().pluginSounds).toEqual([]);
    await expect(presets.addEffect("lead", "plugin/test-tone/quiet")).rejects.toThrow("not available");
  });

  it("keeps chain edits and other captures made while an effect is captured", async () => {
    const { files, host, services } = fixture('song tempo=120\nform A:1\ntrack lead sound=synth/warm-pad role=lead\nlead A notes "c4:1/2"\nfx lead = comp thr=-18\n');
    const presets = new PluginTrackAssigner(services, files);
    const capture = host.capturePluginSound.bind(host);
    const pending: Array<() => void> = [];

    host.capturePluginSound = (request) => new Promise((resolve) => pending.push(() => resolve(capture(request))));

    const first = presets.addEffect("lead", "plugin/hall/room");

    await vi.waitFor(() => expect(pending).toHaveLength(1));

    const sat = { kind: "sat", name: null, bypass: false, arg: null, bands: [], flags: [], params: { drive: 3 }, words: {} };

    expect(files.applyScoreTransaction([{ kind: "setEffects", target: "lead", slots: [sat] }]).ok).toBe(true);

    const second = presets.addEffect("lead", "plugin/hall/room");

    await vi.waitFor(() => expect(pending).toHaveLength(2));

    for (const release of pending) {
      release();
    }

    await Promise.all([first, second]);

    expect(files.activeSong().score).toContain("fx lead = sat drive=3 | plugin hall/room | plugin hall/room-2");
    expect(files.get().pluginSounds.map((sound) => sound.name)).toEqual(["room", "room-2"]);
  });

  it("set_effects captures a plugin effect preset with values by name and in the plugin's words, and reports what the plugin read", async () => {
    const { files, call } = fixture();

    const outcome = await call("set_effects", {
      revision: files.scores.revision,
      chains: [{ track: "lead", effects: [{ kind: "comp" }, { kind: "plugin", preset: "plugin/hall/room", params: { Cutoff: "0.7", "43": 0.5, Nope: 1, Volume: "loud" } }] }],
    });

    expect(outcome.ok).toBe(true);
    expect(files.activeSong().score).toContain("fx lead = comp | plugin hall/room");
    expect(files.get().pluginSounds.find((sound) => sound.slug === "hall")?.params).toEqual({ "42": 0.7, "43": 0.5 });

    const report = (outcome as { data: { pluginEffects: Array<{ applied: string[]; notApplied: Array<{ param: string }> }> } }).data.pluginEffects[0];

    expect(report?.applied).toEqual(["Volume: 0.5", "Cutoff: 0.7"]);
    expect(report?.notApplied.map((entry) => entry.param)).toEqual(["Nope", "Volume"]);
  });

  it("set_effects tunes a sound another chain plays as its own copy, and find_sounds details reads a slot's controls", async () => {
    const { files, call } = fixture('song tempo=120\nform A:1\ntrack lead sound=synth/warm-pad role=lead\ntrack keys sound=synth/warm-pad role=keys\nlead A notes "c4:1/2"\n');

    await call("set_effects", {
      revision: files.scores.revision,
      chains: [{ track: "lead", effects: [{ kind: "plugin", preset: "plugin/hall/room" }] }, { track: "keys", effects: [{ kind: "plugin", sound: "hall/room" }] }],
    });

    const tuned = await call("set_effects", { revision: files.scores.revision, chains: [{ track: "keys", effects: [{ kind: "plugin", sound: "hall/room", params: { Cutoff: 0.2 } }] }] });

    expect(tuned.ok).toBe(true);
    expect(files.activeSong().score).toContain("fx lead = plugin hall/room");
    expect(files.activeSong().score).toContain("fx keys = plugin hall/room-2");
    expect(files.get().pluginSounds.find((sound) => sound.name === "room-2")?.params).toEqual({ "42": 0.2 });

    const details = await call("find_sounds", { details: true, effect: { track: "keys", slot: "hall" }, query: "cut" });

    expect(details.ok).toBe(true);
    expect((details as { data: { params: Array<{ name: string; value: number }> } }).data.params.map((param) => [param.name, param.value])).toEqual([["Cutoff", 0.2]]);
  });

  it("refuses controls and lanes outside a plugin parameter's plain range, keeping the rest", async () => {
    const { files, call } = fixture('song tempo=120\nform A:1\ntrack lead sound=synth/warm-pad role=lead\nlead A notes "c4:1/2"\n');

    await call("set_effects", { revision: files.scores.revision, chains: [{ track: "lead", effects: [{ kind: "plugin", preset: "plugin/hall/room" }] }] });

    const controls = await call("add_controls", {
      revision: files.scores.revision,
      controls: [{ track: "lead", name: "Cut", target: "fx.hall.param:42", range: "1..20", default: "3" }, { track: "lead", name: "Air", target: "fx.hall.param:43", range: "0..1", default: "0.5" }],
    });

    const lanes = await call("automate", {
      revision: files.scores.revision,
      lanes: [{ track: "lead", target: "fx.hall.param:42", section: "A", from: 0.2, to: 0.9 }, { track: "lead", target: "fx.hall.param:42", section: "A", from: -30, to: 0 }],
    });

    expect(JSON.stringify(controls)).toContain("takes plain values 0..1");
    expect(files.activeSong().score).toContain("macro lead.Air = fx.hall.param:43");
    expect(files.activeSong().score).not.toContain("lead.Cut");
    expect(JSON.stringify(lanes)).toContain("not -30");
    expect(files.activeSong().score).toContain("auto lead.fx.hall.param:42 A 0.2 -> 0.9");
  });

  it("tunes one of two slots playing the same sound as its own copy, by agent and by the slot panel", async () => {
    const { files, call, services } = fixture();

    await call("set_effects", { revision: files.scores.revision, chains: [{ track: "lead", effects: [{ kind: "plugin", preset: "plugin/hall/room" }] }] });

    await call("set_effects", {
      revision: files.scores.revision,
      chains: [{ track: "lead", effects: [{ kind: "plugin", name: "a", sound: "hall/room" }, { kind: "plugin", name: "b", sound: "hall/room" }] }],
    });

    await call("set_effects", {
      revision: files.scores.revision,
      chains: [{ track: "lead", effects: [{ kind: "plugin", name: "a", sound: "hall/room", params: { Cutoff: 0.2 } }, { kind: "plugin", name: "b", sound: "hall/room" }] }],
    });

    expect(files.activeSong().score).toContain("fx lead = plugin@a hall/room-2 | plugin@b hall/room");
    expect(files.get().pluginSounds.find((sound) => sound.name === "room")?.params["42"]).toBeUndefined();

    const editor = new PluginParameterEditor(new PluginSoundInspector(services.index, services.host), files);

    editor.setParam("plugin/hall/room-2", 43, 0.3, { chain: "lead", slot: 0 });
    expect(files.get().pluginSounds.find((sound) => sound.name === "room-2")?.params).toEqual({ "42": 0.2, "43": 0.3 });

    const slots = ScoreParser.parse({ text: files.activeSong().score }).effects[0]?.slots ?? [];

    files.scores.apply([{ kind: "setEffects", target: "lead", slots: [...slots, ...slots.slice(1).map((slot) => ({ ...slot, name: "c" }))] }]);
    editor.setParam("plugin/hall/room", 43, 0.9, { chain: "lead", slot: 1 });

    expect(files.activeSong().score).toContain("fx lead = plugin@a hall/room-2 | plugin@b hall/room-3 | plugin@c hall/room");
    expect(files.get().pluginSounds.find((sound) => sound.name === "room")?.params["43"]).toBeUndefined();

    files.undo();
    expect(files.activeSong().score).toContain("fx lead = plugin@a hall/room-2 | plugin@b hall/room | plugin@c hall/room");
  });

  it("tunes a sound another song plays as its own copy", async () => {
    const { files, call } = fixture();

    await call("set_effects", { revision: files.scores.revision, chains: [{ track: "lead", effects: [{ kind: "plugin", preset: "plugin/hall/room" }] }] });

    const first = files.activeSong().id;

    files.songs.create("Other", "song tempo=120\nform A:1\nplugin hall = org.nodaw.test.hall\ntrack keys sound=synth/warm-pad role=keys\nfx keys = plugin hall/room\n");
    files.activateSong(first);
    await call("set_effects", { revision: files.scores.revision, chains: [{ track: "lead", effects: [{ kind: "plugin", sound: "hall/room", params: { Cutoff: 0.1 } }] }] });

    expect(files.activeSong().score).toContain("fx lead = plugin hall/room-2");
    expect(files.get().pluginSounds.find((sound) => sound.name === "room")?.params["42"]).toBeUndefined();
  });

  it("set_effects puts a library effect into a slot with the agent's values, and refuses a library instrument", async () => {
    const { files, call, library } = fixture();

    await call("set_effects", { revision: files.scores.revision, chains: [{ track: "lead", effects: [{ kind: "plugin", preset: "plugin/hall/room" }] }] });
    await call("set_sound", { revision: files.scores.revision, sounds: [{ track: "lead", preset: "plugin/test-tone/loud" }] });

    const hall = files.get().pluginSounds.find((sound) => sound.slug === "hall")!;
    const tone = files.get().pluginSounds.find((sound) => sound.slug === "test-tone")!;

    await library.save({ sound: hall, pluginName: "Hall", name: "Wide Hall", description: "", macros: [] });
    await library.save({ sound: tone, pluginName: "Test Tone", name: "Lead Tone", description: "", macros: [] });

    await call("set_effects", { revision: files.scores.revision, chains: [{ track: "master", effects: [{ kind: "plugin", preset: "plugin-library/wide-hall", params: { Cutoff: 0.3 } }] }] });

    expect(files.activeSong().score).toContain("fx lead = plugin hall/room\n");
    expect(files.activeSong().score).toContain("fx master = plugin hall/room-2");
    expect(files.get().pluginSounds.find((sound) => sound.name === "room-2")?.params["42"]).toBe(0.3);
    expect(files.get().pluginSounds.find((sound) => sound.name === "room")?.params["42"]).toBeUndefined();

    const instrument = await call("set_effects", { revision: files.scores.revision, chains: [{ track: "lead", effects: [{ kind: "comp" }, { kind: "plugin", preset: "plugin-library/lead-tone" }] }] });

    expect(JSON.stringify(instrument)).toContain("is an instrument sound of Test Tone");
  });

  it("offer_sounds plays a plugin preset as its origin beside the song: nothing captured, the project untouched", async () => {
    const { files, services } = fixture();
    const capture = vi.spyOn(services.host, "capturePluginSound");
    const inquiries = new AgentInquiries();
    const resources = { instructions: "", skills: [], loadSkill: () => Promise.resolve(null), readSkillResource: () => Promise.resolve(null), interactions: { questions: true, soundChoices: true } };
    const offer = AgentToolSetFactory.create({ projectFiles: files, plugins: services, inquiries, resources }).find((tool) => tool.name === "offer_sounds")!;
    const before = { score: files.currentSong()?.score, sounds: files.current()?.pluginSounds };
    const clip = { kind: "notes", pattern: "C4:1/4 E4:1/4" };

    void offer.handle({ parts: [{ part: "Lead", role: "lead", clip, candidates: [{ sound: "plugin/test-tone/loud" }, { sound: "synth/saw-lead" }] }] }, { contextKey: "test", isCurrent: () => true });
    await vi.waitFor(() => expect(inquiries.snapshot()).toHaveLength(1));

    const candidate = (inquiries.snapshot()[0] as AgentSoundInquiry).groups[0]?.candidates[0];
    const instrument = candidate?.plan.tracks[0]?.instrument;

    expect(candidate?.name).toBe("Loud");
    expect(instrument?.kind).toBe("clap");
    expect(instrument?.params).toMatchObject({ pluginId: TONE_PLUGIN.id, preset: { key: "loud" } });
    expect(instrument?.params).not.toHaveProperty("stateRef");
    expect(capture).not.toHaveBeenCalled();
    expect({ score: files.currentSong()?.score, sounds: files.current()?.pluginSounds }).toEqual(before);

    const effect = await offer.handle({ parts: [{ part: "Space", role: "pad", clip, candidates: [{ sound: "plugin/hall/room" }] }] }, { contextKey: "test", isCurrent: () => true });

    expect(effect).toMatchObject({ ok: false, error: expect.stringContaining("effect") as unknown });
  });
});
