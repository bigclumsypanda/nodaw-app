import { describe, expect, it } from "vitest";

import { LOUDNESS_TARGET_PRESETS } from "@/Application/Audio/Config/DefaultMixChainConfig";
import { INSTRUMENT_CHAINS } from "@/Application/Audio/Config/InstrumentChainsConfig";
import { SoundPresetCatalog } from "@/Application/Audio/Config/SoundPresets";
import { RenderPlanCompiler } from "@/Application/Audio/Models/RenderPlanCompiler";
import { RenderPlanDiffer } from "@/Application/Audio/Models/RenderPlanDiffer";
import type { KitParams } from "@/Application/Audio/Types/KitParams";
import type { PatchParams } from "@/Application/Audio/Types/PatchParams";
import { ContentCatalog } from "@/Application/Content/Models/ContentCatalog";
import type { ContentPackSummary } from "@/Application/Ports/Interfaces/ContentPort";
import { ExpansionEngine } from "@/Domain/Music/Expansion/Models/ExpansionEngine";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import { contentPackFixture } from "@test/Fakes/ContentPackFixture";
import { EXAMPLE_SCORE, KEYCHANGE_SCORE } from "@test/ScoreFixtures";

function compile(text: string)
{
  const score = ScoreParser.parse({ text });
  const performed = ExpansionEngine.expand(score);

  return RenderPlanCompiler.compile({
    score,
    performed,
    dependencies: [{ id: "pack/demo", version: "1.2.0", hash: "abc" }],
  }).plan;
}

describe("RenderPlanCompiler", () => {
  it("keeps a track with the longest instrument chain and every mix intent within the engine's insert limit", () => {
    const plan = compile(`song tempo=120 key=E:major meter=4/4 seed=1 gen=1
form A:4
chords A: E
track drums sound=drum/rock-kit role=drums
track guitar sound=synth/saw-lead role=lead chain=guitar-lead
drums A drums "k . s ."
guitar A melody "1 2 3 5"
mix guitar brightness=0.8 punch=0.5 drive=0.5 width=0.5 echo=0.5 texture=0.5 duck=0.5 filter=0.3 lowcut=0.2 gate=0.5 crush=0.4 stutter=0.5`);

    // The engine refuses plans past MAX_INSERTS (24, crates/dsp/src/plan/validate.rs); the automatic mix may add one EQ.
    expect(plan.tracks.find((track) => track.id === "guitar")?.inserts.length).toBeLessThanOrEqual(23);
  });

  it("compiles the P-4 fixture into a valid plan with curated sounds", () => {
    const plan = compile(EXAMPLE_SCORE);

    expect(plan.version).toBe(1);
    expect(plan.sampleRate).toBe(48_000);
    expect(plan.gen).toBe(1);
    expect(plan.tracks.map((track) => track.id)).toEqual(["pad", "bass", "drums", "lead", "drums/intense"]);
    expect(plan.tracks.find((track) => track.id === "pad")?.instrument.kind).toBe("synth");
    expect(plan.tracks.find((track) => track.id === "drums")?.instrument.kind).toBe("drum");
    expect(plan.tracks.find((track) => track.id === "bass")?.instrument.kind).toBe("synth");
    expect(plan.tracks.find((track) => track.id === "lead")?.instrument.kind).toBe("synth");
    expect(plan.tracks.find((track) => track.id === "drums/intense")?.instrument.kind).toBe("drum");
    expect(plan.tracks.find((track) => track.id === "drums")?.bus).toBe("drums");
    expect(plan.tracks.find((track) => track.id === "drums/intense")?.bus).toBe("drums");
    const leadSends = plan.tracks.find((track) => track.id === "lead")?.sends ?? [];

    expect(leadSends).toHaveLength(1);
    expect(leadSends[0]?.bus).toBe("fx");
    expect(leadSends[0]?.gainDb).toBeCloseTo(-9.1, 0);
    expect(plan.tracks.find((track) => track.id === "bass")?.gainDb).toBe(-4);
    expect(plan.tracks.find((track) => track.id === "pad")?.gainDb).toBe(-10 + INSTRUMENT_CHAINS["pad-lush"].makeupDb);
    expect(plan.buses.map((bus) => bus.id)).toEqual(["music", "drums", "fx"]);
    expect(plan.dependencies).toEqual([{ id: "pack/demo", version: "1.2.0", hash: "abc" }]);
    expect(plan.hash).toMatch(/^[0-9a-f]{16}$/);
    expect(plan.events.length).toBeGreaterThan(0);

    const noteOns = plan.events.filter((event) => event.kind.kind === "noteOn");
    const noteOffs = plan.events.filter((event) => event.kind.kind === "noteOff");

    expect(noteOns.length).toBe(noteOffs.length);

    const onIds = new Set(noteOns.map((event) => (event.kind.kind === "noteOn" ? event.kind.id : -1)));

    expect(onIds.size).toBe(noteOns.length);
    expect(noteOffs.every((event) => event.kind.kind === "noteOff" && onIds.has(event.kind.id))).toBe(true);
    expect(plan.events[0]?.frame).toBe(500_870);

    for (let index = 1; index < plan.events.length; index += 1) {
      expect(plan.events[index]?.frame).toBeGreaterThanOrEqual(plan.events[index - 1]?.frame ?? 0);
    }
  });

  it("builds a real tempo map from section overrides", () => {
    const plan = compile(KEYCHANGE_SCORE);

    expect(plan.tempoMap.changes).toEqual([
      { frame: 0, bpm: 100 },
      { frame: 172_800, bpm: 112 },
    ]);

    expect(plan.durationFrames).toBe(327_086);

    const bStart = 172_800;

    expect(plan.events.some((event) => event.frame >= bStart && event.kind.kind === "noteOn")).toBe(true);
    expect(plan.events.every((event) => event.frame <= plan.durationFrames + 48_000)).toBe(true);
  });

  it("maps macro defaults, brightness and layer intensity", () => {
    const score = ScoreParser.parse({ text: EXAMPLE_SCORE });
    const performed = ExpansionEngine.expand(score);

    const loud = RenderPlanCompiler.compile({ score, performed, dependencies: [] }).plan;
    const pad = loud.tracks.find((track) => track.id === "pad");
    const lead = loud.tracks.find((track) => track.id === "lead");

    const padCutoff = (pad?.instrument.params as { filter: { cutoffHz: number } }).filter.cutoffHz;

    expect(padCutoff).toBeGreaterThan(1_500);
    expect(padCutoff).toBeLessThan(2_000);
    const leadCutoff = (lead?.instrument.params as { filter: { cutoffHz: number } }).filter.cutoffHz;

    expect(leadCutoff).toBeCloseTo(4_160, 0);
    expect(loud.tracks.find((track) => track.id === "drums/intense")?.mute).toBe(false);

    const quiet = RenderPlanCompiler.compile({ score, performed, dependencies: [], intensity: 1 }).plan;

    expect(quiet.tracks.find((track) => track.id === "drums/intense")?.mute).toBe(true);
    expect(quiet.tracks.find((track) => track.id === "drums")?.mute).toBe(false);
  });

  it("reports unknown and unavailable sounds instead of substituting silently", () => {
    const missing = ScoreParser.parse({
      text: 'song tempo=120 key=C:major meter=4/4 seed=1 gen=1\nform A:1\nchords A: I\ntrack lead sound=sfz/vcsl/flute role=lead\nlead A line "1"\n',
    });

    const missingCompilation = RenderPlanCompiler.compile({
      score: missing,
      performed: ExpansionEngine.expand(missing),
      dependencies: [],
    });

    expect(missingCompilation.warnings[0]?.reason).toBe("missing-pack");
    expect(missingCompilation.warnings[0]?.resolved).toBe("synth/saw-lead");
  });

  it("hashes plans stably and changes the hash with the content", () => {
    const plan = compile(EXAMPLE_SCORE);
    const same = compile(EXAMPLE_SCORE);
    const edited = compile(EXAMPLE_SCORE.replace("tempo=92", "tempo=93"));

    expect(plan.hash).toBe(same.hash);
    expect(edited.hash).not.toBe(plan.hash);
  });

  it("keeps compile time bounded at the project-size limits", () => {
    const bars = 1_800;

    const large = `song tempo=120 key=C:major meter=4/4 seed=1 gen=1
form A:${bars}
chords A: I
track lead sound=synth role=lead
lead A line "1*32"
`;

    const score = ScoreParser.parse({ text: large });
    const performed = ExpansionEngine.expand(score);
    const started = performance.now();
    const plan = RenderPlanCompiler.compile({ score, performed, dependencies: [] }).plan;
    const elapsed = performance.now() - started;
    const next = { ...plan, tracks: plan.tracks.map((track) => ({ ...track, gainDb: track.gainDb - 1 })) };
    const diffStarted = performance.now();
    const diffs = RenderPlanDiffer.diff(plan, next);
    const diffElapsed = performance.now() - diffStarted;

    console.info(
      `[nodaw] RenderPlan compile: ${performed.events.length} performed events → ${plan.events.length} plan events in ${elapsed.toFixed(1)} ms; diff in ${
        diffElapsed.toFixed(2)
      } ms (${diffs.length} updates)`,
    );

    expect(plan.events.length).toBeGreaterThan(100_000);
    expect(elapsed).toBeLessThan(2_000);
    expect(diffElapsed).toBeLessThan(500);

    const lastIndex = plan.events.length - 1;
    const lastEvent = plan.events[lastIndex];
    const previousEvent = plan.events[lastIndex - 1];

    expect(lastEvent).toBeDefined();
    expect(previousEvent).toBeDefined();

    const noteEdited = {
      ...plan,
      events: [
        ...plan.events.slice(0, lastIndex - 1),
        { ...previousEvent!, frame: previousEvent!.frame + 12 },
        lastEvent!,
      ],
    };

    const patchDiffs = RenderPlanDiffer.diff(plan, noteEdited);
    const patch = patchDiffs.find((entry) => entry.kind === "setEventsRange");
    const payload = JSON.stringify(patchDiffs);
    const patchEvents = patch?.kind === "setEventsRange" ? patch.events.length : -1;

    console.info(`[nodaw] one-note edit at the limit: ${patchEvents} events, ${(payload.length / 1024).toFixed(1)} KB`);

    expect(patch).toBeDefined();
    expect(payload.length).toBeLessThan(100_000);
  });
});

describe("RenderPlanCompiler — default mix chain", () => {
  function inserts(plan: ReturnType<typeof compile>)
  {
    const pad = plan.tracks.find((track) => track.id === "pad");
    const bass = plan.tracks.find((track) => track.id === "bass");
    const drums = plan.tracks.find((track) => track.id === "drums");

    const duck = (track: typeof pad) =>
      (track?.inserts ?? []).map((insert) => insert.params as { sidechain?: string | null }).find((params) => params.sidechain !== undefined && params.sidechain !== null);

    return {
      pad: (pad?.inserts ?? []).map((insert) => insert.kind),
      bass: (bass?.inserts ?? []).map((insert) => insert.kind),
      drums: (drums?.inserts ?? []).map((insert) => insert.kind),
      padDuck: duck(pad),
      bassDuck: duck(bass),
      master: plan.master.inserts.map((insert) => insert.kind),
      masterGain: plan.master.gainDb,
      buses: plan.buses.map((bus) => ({ id: bus.id, inserts: bus.inserts.map((insert) => insert.kind) })),
      loudness: (plan.master.inserts.find((insert) => insert.kind === "loudnessGain")?.params as { gainDb: number }).gainDb,
      ceiling: (plan.master.inserts.find((insert) => insert.kind === "limiter")?.params as { ceilingDb: number }).ceilingDb,
    };
  }

  it("emits per-role channel processing, the bus structure and the master chain", () => {
    const chain = inserts(compile(EXAMPLE_SCORE));

    expect(chain.pad).toEqual(["chorus", "airwindows", "airwindows", "hpf", "eq3", "peq", "compressor", "compressor"]);
    expect(chain.bass).toEqual(["peq", "compressor", "compressor"]);
    expect(chain.drums).toEqual([]);

    expect(chain.buses).toEqual([
      { id: "music", inserts: [] },
      { id: "drums", inserts: ["compressor"] },
      { id: "fx", inserts: ["reverb"] },
    ]);

    expect(chain.master).toEqual(["eq3", "compressor", "stereoImage", "loudnessGain", "softClip", "limiter"]);
    expect(chain.masterGain).toBe(0);
    expect(chain.loudness).toBe(LOUDNESS_TARGET_PRESETS["streaming"]?.loudnessGainDb);
    expect(chain.ceiling).toBeLessThanOrEqual(15);
  });

  it("auto-ducks bass and pad from the main drums track, with an opt-out", () => {
    const chain = inserts(compile(EXAMPLE_SCORE));

    expect(chain.bassDuck?.sidechain).toBe("drums");
    expect(chain.padDuck?.sidechain).toBe("drums");

    const optedOut = inserts(compile(EXAMPLE_SCORE.replace("mix bass level=3 space=0.1", "mix bass level=3 space=0.1 duck=0")));

    expect(optedOut.bassDuck).toBeUndefined();
    expect(optedOut.padDuck?.sidechain).toBe("drums");

    const noDrums = inserts(compile(EXAMPLE_SCORE.replace("track drums sound=drum/kit-trap role=drums\n", "")));

    expect(noDrums.bassDuck).toBeUndefined();
    expect(noDrums.padDuck).toBeUndefined();
  });

  it("adds bounded inserts for the semantic track controls", () => {
    const text = EXAMPLE_SCORE.replace("mix bass level=3 space=0.1", "mix bass level=3 space=0.1 drive=0.5 width=0.4 punch=0.6");

    const plan = compile(text);
    const bass = plan.tracks.find((track) => track.id === "bass");
    const kinds = (bass?.inserts ?? []).map((insert) => insert.kind);

    expect(kinds).toEqual(["peq", "compressor", "transient", "saturation", "chorus", "compressor"]);

    const transient = bass?.inserts.find((insert) => insert.kind === "transient")?.params as { attack: number; sustain: number };
    const saturation = bass?.inserts.find((insert) => insert.kind === "saturation")?.params as { driveDb: number; mix: number };
    const chorus = bass?.inserts.find((insert) => insert.kind === "chorus")?.params as { spread: number; mix: number };

    expect(transient.attack).toBeCloseTo(0.6, 5);
    expect(transient.sustain).toBeCloseTo(-0.12, 5);
    expect(saturation.driveDb).toBeCloseTo(9, 5);
    expect(saturation.mix).toBe(1);
    expect(chorus.spread).toBeCloseTo(0.4, 5);
    expect(chorus.mix).toBeCloseTo(0.14, 5);
  });

  it("wires the echo and texture controls and the master reverb selection", () => {
    const text = `song tempo=100 key=C:major meter=4/4 seed=1 gen=1
form A:2
chords A: I
track t sound=synth/pluck-synth role=keys
t A melody "1 - 3 -"
mix t echo=0.5 texture=0.6
master reverb=hall room=0.3 reverb.lowcut=250
`;

    const plan = compile(text);
    const track = plan.tracks.find((candidate) => candidate.id === "t");

    const echo = track?.inserts.find((insert) => insert.kind === "delay")?.params as { feedback: number; mix: number; pingPong: boolean; sync: string; bpm: number } | undefined;

    const texture = track?.inserts.find((insert) => insert.kind === "granular")?.params as { mix: number; freeze: boolean } | undefined;

    const reverb = plan.buses.find((bus) => bus.id === "fx")?.inserts[0];

    expect(texture?.mix).toBeCloseTo(0.3, 5);
    expect(texture?.freeze).toBe(false);
    expect(echo?.pingPong).toBe(true);
    expect(echo?.sync).toBe("1/8D");
    expect(echo?.bpm).toBe(100);
    expect(echo?.feedback).toBeCloseTo(0.35, 5);
    expect(echo?.mix).toBeCloseTo(0.225, 5);
    expect(reverb?.kind).toBe("reverb");
    expect(reverb?.params).toMatchObject({ space: "hall", room: 0.3, predelayFrames: 1800, lowCutHz: 250, highCutHz: 12_000 });

    const unknown = compile(text.replace("master reverb=hall room=0.3 reverb.lowcut=250", "master reverb=freeverb"));

    expect(unknown.buses.find((bus) => bus.id === "fx")?.inserts[0]?.params).toMatchObject({ space: "plate-dark", room: 0.5, lowCutHz: 180 });
  });

  it("adds the room bus only when a track sends to it, next to the long tail", () => {
    const text = `song tempo=120 key=C:major meter=4/4 seed=1 gen=1
form A:2
chords A: I
track t sound=synth/pluck-synth role=keys
track d sound=drum/kit-trap role=drums
t A melody "1 - 3 -"
d A "k . s ."
mix t space=0.4
`;

    const without = compile(text);

    expect(without.buses.map((bus) => bus.id)).toEqual(["music", "drums", "fx"]);
    expect(without.tracks.flatMap((track) => track.sends.map((send) => send.bus))).not.toContain("fx-room");

    const withRoom = compile(`${text}mix d room=0.5\nmaster room.reverb=studio room.room=0.7\n`);
    const drums = withRoom.tracks.find((track) => track.id === "d");
    const keys = withRoom.tracks.find((track) => track.id === "t");
    const roomBus = withRoom.buses.find((bus) => bus.id === "fx-room");

    expect(withRoom.buses.map((bus) => bus.id)).toEqual(["music", "drums", "fx", "fx-room"]);
    expect(drums?.sends).toEqual([{ bus: "fx-room", gainDb: 20 * Math.log10(0.5) }]);
    expect(keys?.sends).toEqual([{ bus: "fx", gainDb: 20 * Math.log10(0.4) }]);
    expect(roomBus?.output).toBe("master");
    expect(roomBus?.inserts[0]?.params).toMatchObject({ space: "studio", room: 0.7 });
    expect(withRoom.buses.find((bus) => bus.id === "fx")?.inserts[0]?.params).toMatchObject({ space: "plate-dark", room: 0.5 });
    expect(compile(`${text}mix d room=0.3\n`).buses.find((bus) => bus.id === "fx-room")?.inserts[0]?.params).toMatchObject({ space: "room-small" });
    expect(compile(`${text}mix d room=0\n`).buses.map((bus) => bus.id)).not.toContain("fx-room");
  });

  it("shares one layer energy budget across every allowed intensity", () => {
    const text = `song tempo=120 key=C:major meter=4/4 seed=5 gen=1
form A:2
chords A: I
track drums sound=drum/kit-trap role=drums
layer drums/soft of drums level=1 sound=drum/kit-trap
layer drums/mid of drums level=2 sound=drum/kit-trap
layer drums/full of drums level=3 sound=drum/kit-trap
drums A "k . s ."
drums/soft A "h*8"
drums/mid A "k . . ."
drums/full A "c*4"
`;

    const compileAt = (intensity: number) => {
      const score = ScoreParser.parse({ text });

      return RenderPlanCompiler.compile({ score, performed: ExpansionEngine.expand(score), dependencies: [], intensity }).plan;
    };

    const gain = (plan: ReturnType<typeof compileAt>, id: string) => plan.tracks.find((track) => track.id === id)?.gainDb ?? Number.NaN;
    const one = compileAt(1);
    const two = compileAt(2);
    const three = compileAt(3);

    expect(gain(one, "drums")).toBeCloseTo(-6 - 10 * Math.log10(2), 4);
    expect(gain(two, "drums")).toBeCloseTo(-6 - 10 * Math.log10(3), 4);
    expect(gain(three, "drums")).toBeCloseTo(-12, 4);
    expect(gain(three, "drums/full")).toBeCloseTo(gain(three, "drums"), 4);
    expect(one.tracks.find((track) => track.id === "drums/mid")?.mute).toBe(true);
    expect(two.tracks.find((track) => track.id === "drums/full")?.mute).toBe(true);
    expect(three.tracks.find((track) => track.id === "drums/full")?.mute).toBe(false);
  });

  it("selects the preset from `master target=` and lets `master loudness=` override the gain", () => {
    const streaming = inserts(compile(EXAMPLE_SCORE));
    const game = inserts(compile(EXAMPLE_SCORE.replace("master target=streaming", "master target=game")));
    const trailer = inserts(compile(EXAMPLE_SCORE.replace("master target=streaming", "master target=trailer")));
    const override = inserts(compile(EXAMPLE_SCORE.replace("master target=streaming", "master target=streaming loudness=-3")));
    const unknown = inserts(compile(EXAMPLE_SCORE.replace("master target=streaming", "master target=podcast")));

    expect(game.loudness).toBe(LOUDNESS_TARGET_PRESETS["game"]?.loudnessGainDb);
    expect(trailer.loudness).toBe(LOUDNESS_TARGET_PRESETS["trailer"]?.loudnessGainDb);
    expect(game.loudness).toBeLessThan(streaming.loudness);
    expect(trailer.loudness).toBeGreaterThan(streaming.loudness);
    expect(override.loudness).toBe(-3);
    expect(unknown.loudness).toBe(streaming.loudness);
    expect(unknown.ceiling).toBeLessThanOrEqual(15);

    expect(LOUDNESS_TARGET_PRESETS["streaming"]).toMatchObject({ targetLufs: -14, truePeakDb: -1 });
    expect(LOUDNESS_TARGET_PRESETS["game"]).toMatchObject({ targetLufs: -18, truePeakDb: -1 });
    expect(LOUDNESS_TARGET_PRESETS["trailer"]).toMatchObject({ targetLufs: -12, truePeakDb: -1 });
  });
});

const PACK_SCORE = `song tempo=120 key=C:major meter=4/4 seed=1 gen=1
form A:1
chords A: I
track t sound=sfz/salamander/grand role=keys
t A line "1"
`;

describe("RenderPlanCompiler — content packs", () => {
  function compilePack(content: ContentCatalog | undefined)
  {
    const score = ScoreParser.parse({ text: PACK_SCORE });
    const performed = ExpansionEngine.expand(score);

    return RenderPlanCompiler.compile({ score, performed, dependencies: [], ...(content === undefined ? {} : { content }) });
  }

  it("falls back to the role default and names the missing pack", () => {
    const compiled = compilePack(ContentCatalog.EMPTY);
    const track = compiled.plan.tracks[0];
    const warning = compiled.warnings.find((entry) => entry.reason === "missing-pack");

    expect(track?.instrument.kind).toBe("synth");
    expect(warning?.requested).toBe("sfz/salamander/grand");
    expect(warning?.resolved).toBe("synth/e-piano");
    expect(compiled.plan.dependencies).toEqual([]);
  });

  it("compiles the sfizz instrument and pins the installed pack", () => {
    const catalog = new ContentCatalog([contentPackFixture()]);
    const compiled = compilePack(catalog);
    const track = compiled.plan.tracks[0];

    expect(track?.instrument.kind).toBe("sfizz");
    expect(track?.instrument.params).toEqual({ path: "salamander/Salamander Grand Piano V3.sfz" });
    expect(compiled.plan.dependencies).toEqual([{ id: "salamander", version: "3.0.0", hash: "f".repeat(64) }]);
    expect(compiled.warnings).toEqual([]);
  });

  it("reports a used pack that changed since the project locked it", () => {
    const score = ScoreParser.parse({ text: PACK_SCORE });
    const locked = [{ id: "salamander", version: "2.0.0", hash: "e".repeat(64) }];
    const compiled = RenderPlanCompiler.compile({ score, performed: ExpansionEngine.expand(score), dependencies: locked, content: new ContentCatalog([contentPackFixture()]) });

    expect(compiled.warnings).toMatchObject([{ kind: "pack", reason: "pack-changed", requested: "salamander", resolved: "3.0.0" }]);
  });

  it("splits a large pack correction across the instrument cap and the track fader", () => {
    const summary = contentPackFixture();
    const boosted = new ContentCatalog([{ ...summary, instruments: [{ ...summary.instruments[0]!, gainDb: 33.5 }] }]);
    const compiled = compilePack(boosted);
    const track = compiled.plan.tracks[0];

    expect(track?.instrument.gainDb).toBe(24);
    expect(track?.gainDb).toBeCloseTo(-8 + 9.5, 5);
  });

  it("keeps the project lock entry when it already pins the pack", () => {
    const score = ScoreParser.parse({ text: PACK_SCORE });
    const performed = ExpansionEngine.expand(score);

    const compiled = RenderPlanCompiler.compile({
      score,
      performed,
      dependencies: [{ id: "salamander", version: "3.0.0", hash: "f".repeat(64) }],
      content: new ContentCatalog([contentPackFixture()]),
    });

    expect(compiled.plan.dependencies).toEqual([{ id: "salamander", version: "3.0.0", hash: "f".repeat(64) }]);
  });
});

describe("RenderPlanCompiler — one-shot content", () => {
  const kitPack = contentPackFixture({
    id: "sonic-pi-kits",
    instruments: [{
      id: "sonic-pi-kits/house",
      name: "House kit",
      path: "house.sfz",
      roles: ["drums"],
      tags: ["kit"],
      description: "Sampled house kit.",
      gainDb: 23.2,
      drumMap: { k: { notes: [36] }, h: { notes: [42] } },
      portable: true,
      fillKit: "drum/kit-trap",
    }],
  });

  const libraryPack = contentPackFixture({
    id: "sfx-impacts",
    instruments: [{
      id: "sfx-impacts/impact-metal-heavy-1",
      name: "Metal hit",
      path: "impact-metal-heavy-1.sfz",
      roles: ["fx"],
      tags: ["impact"],
      description: "Metal hit.",
      gainDb: -2,
      portable: true,
      sample: "samples/m.wav",
      category: "impact",
    }],
  });

  function compileWith(text: string, packs: readonly ContentPackSummary[])
  {
    const score = ScoreParser.parse({ text });

    return RenderPlanCompiler.compile({ score, performed: ExpansionEngine.expand(score), dependencies: [], content: new ContentCatalog(packs) });
  }

  it("plays a one-shot kit's recorded lanes from its samples and the rest from its fill kit", () => {
    const compiled = compileWith('song tempo=120 key=C:major meter=4/4 seed=1 gen=1\nform A:1\nchords A: I\ntrack d sound=sfz/sonic-pi-kits/house role=drums\nd A "k . s . | h h t1 ."\n', [kitPack]);
    const instrument = compiled.plan.tracks[0]?.instrument;
    const params = instrument?.params as KitParams;
    const synth = SoundPresetCatalog.presets.find((preset) => preset.id === "drum/kit-trap")?.instrument;

    expect(instrument?.kind).toBe("kit");
    expect(params.samples).toEqual({ path: "sonic-pi-kits/house.sfz", notes: [36, 42], gainDb: 23.2 - (synth?.gainDb ?? 0) });
    expect(params.synth).toEqual(synth?.params);
    expect(compiled.warnings.filter((warning) => warning.kind === "drumLane")).toEqual([]);
    expect(compiled.plan.dependencies.map((dependency) => dependency.id)).toEqual(["sonic-pi-kits"]);
  });

  it("resolves a patch's recorded source to the library WAV and pins its pack", () => {
    const compiled = compileWith(
      'song tempo=120 key=C:major meter=4/4 seed=1 gen=1\nform A:1\nchords A: I\ntrack s sound=patch/hit role=fx\npatch hit = sample s sound=sfx/lib/impact/metal-heavy-1 | env e a=0.001 d=0 s=1 r=1 -> amp\ns A line "1"\n',
      [libraryPack],
    );

    const node = (compiled.plan.tracks[0]?.instrument.params as PatchParams).nodes[0];

    expect(node).toMatchObject({ kind: "sample", sound: "sfx/lib/impact/metal-heavy-1", path: "sfx-impacts/samples/m.wav" });
    expect(compiled.plan.dependencies.map((dependency) => dependency.id)).toEqual(["sfx-impacts"]);
    expect(compiled.warnings).toEqual([]);
  });

  it("keeps a mixed recipe valid when its recorded source is not installed (review 1)", () => {
    const compiled = compileWith(
      'song tempo=120 key=C:major meter=4/4 seed=1 gen=1\nform A:1\nchords A: I\ntrack s sound=patch/hit role=fx\npatch hit = sample s sound=sfx/lib/impact/metal-heavy-1 level=0.5 tune=0 start=0 keytrack=off | osc o sine level=0.1 | mix m with=s level=0.5 | env amp a=0.001 d=0.1 s=0.7 r=0.1 -> amp | vary s.tuneCents range=-50..50\ns A line "1"\n',
      [],
    );

    const params = compiled.plan.tracks[0]?.instrument.params as PatchParams;

    expect(params.nodes.map((node) => node.kind)).toEqual(["noise", "osc", "mix", "env"]);
    expect(params.nodes[0]).toEqual({ kind: "noise", id: "s", level: 0 });
    expect(params.varies ?? []).toEqual([]);
    expect(compiled.warnings.map((warning) => warning.message).join(" ")).toContain("source is silent");
  });

  it("plays a generated project sample once the engine holds it and keeps it silent before", () => {
    const text = 'song tempo=120 key=C:major meter=4/4 seed=1 gen=1\nform A:1\nchords A: I\ntrack s sound=sfx/door-1 role=fx\ns A line "1"\n';

    const recipe =
      "generated model=stable-audio-sfx/small-sfx@1.0 seed=7 seconds=2 prompt=heavy door slam\nsample s asset=gen-door-1-0a1b2c3d.wav level=0.5 tune=0 start=0 keytrack=off\nenv amp a=0.0001 d=0.25 s=1 r=20 -> amp";

    const score = ScoreParser.parse({ text });

    const compileFor = (samples: ReadonlySet<string>) =>
      RenderPlanCompiler.compile({ score, performed: ExpansionEngine.expand(score), dependencies: [], sounds: new Map([["door-1", recipe]]), projectSamples: samples });

    const held = compileFor(new Set(["gen-door-1-0a1b2c3d.wav"]));
    const missing = compileFor(new Set());

    expect((held.plan.tracks[0]?.instrument.params as PatchParams).nodes[0]).toMatchObject({ kind: "sample", sound: "", path: "@project/samples/gen-door-1-0a1b2c3d.wav" });
    expect(held.warnings).toEqual([]);
    expect(missing.warnings.map((warning) => warning.message).join(" ")).toContain("generated sample `gen-door-1-0a1b2c3d.wav` is not in the project");
  });

  it("cannot turn a missing sample into noise through its declared macro, while other macros still work", () => {
    const compiled = compileWith(
      'song tempo=120 key=C:major meter=4/4 seed=1 gen=1\nform A:1\ntrack t sound=patch/hit role=fx\npatch hit = sample s sound=sfx/lib/impact/metal-heavy-1 | osc o sine level=0.1 | mix m with=s level=0.5 | param sampleLevel = s.level range=0..1 default=0.5 | param oscillatorLevel = o.level range=0..1 default=0.1\nmacro t.sampleLevel = sound.level range=0..1 default=1\nmacro t.oscillatorLevel = sound.level range=0..1 default=0.2\nt A line "1"\n',
      [],
    );

    const instrument = compiled.plan.tracks[0]?.instrument;
    const params = instrument?.params as PatchParams;

    expect(params.nodes[0]).toEqual({ kind: "noise", id: "s", level: 0 });
    expect(params.nodes[1]).toMatchObject({ kind: "osc", id: "o", level: 0.2 });
    expect(instrument?.gainDb).toBe(4);
    expect(compiled.warnings.map((warning) => warning.message).join(" ")).toContain("source is silent");
  });

  it("falls back when a patch's only recorded source is not installed", () => {
    const compiled = compileWith(
      'song tempo=120 key=C:major meter=4/4 seed=1 gen=1\nform A:1\nchords A: I\ntrack s sound=patch/hit role=fx\npatch hit = sample s sound=sfx/lib/impact/metal-heavy-1\ns A line "1"\n',
      [],
    );

    expect(JSON.stringify(compiled.plan.tracks[0]?.instrument)).not.toContain('"sample"');
    expect(compiled.warnings.map((warning) => warning.message).join(" ")).toContain("no playable source left");
  });
});

const SFX_SOUND_SCORE = `song tempo=120 key=C:major meter=4/4 seed=1 gen=1
form A:1
chords A: I
track t sound=sfx/blip role=fx
t A line "1"
`;

describe("RenderPlanCompiler — project sounds", () => {
  function compileSounds(sounds: ReadonlyMap<string, string>)
  {
    const score = ScoreParser.parse({ text: SFX_SOUND_SCORE });

    return RenderPlanCompiler.compile({ score, performed: ExpansionEngine.expand(score), dependencies: [], sounds });
  }

  it("resolves sound=sfx/<name> from the open project's sounds/ recipes", () => {
    const compiled = compileSounds(new Map([["blip", "osc blip sine level=0.8 | filter blipf lp cutoff=2000 res=1 | env amp a=0.001 d=0.1 s=0 r=0.05 -> amp"]]));
    const track = compiled.plan.tracks[0];
    const params = track?.instrument.params as { nodes?: Array<{ kind: string; id: string }> } | undefined;

    expect(track?.instrument.kind).toBe("patch");
    expect(params?.nodes?.some((node) => node.id === "blip")).toBe(true);
    expect(compiled.warnings).toEqual([]);
  });

  it("falls back with a substitution warning when the sound asset is missing", () => {
    const compiled = compileSounds(new Map());
    const warning = compiled.warnings.find((entry) => entry.requested === "sfx/blip");

    expect(warning?.reason).toBe("unknown");
    expect(warning?.resolved).toBe("synth/riser");
  });
});

describe("RenderPlanCompiler — track-level macros", () => {
  it("drives the FX send from the sound.space macro", () => {
    const text = `song tempo=120 key=C:major meter=4/4 seed=1 gen=1\nform A:1\nchords A: I\ntrack t sound=synth/warm-pad role=pad\nmacro t.space = sound.space range=0..1 default=0.5\nt A line "1"\n`;
    const score = ScoreParser.parse({ text });
    const performed = ExpansionEngine.expand(score);
    const compiled = RenderPlanCompiler.compile({ score, performed, dependencies: [] });
    const track = compiled.plan.tracks.find((entry) => entry.id === "t");

    expect(track?.sends).toHaveLength(1);
    expect(track?.sends[0]?.gainDb).toBeCloseTo(20 * Math.log10(0.5), 4);
  });
});

describe("RenderPlanCompiler — patch param declarations", () => {
  it("applies declared macros to the named node fields", () => {
    const text = `song tempo=120 key=C:major meter=4/4 seed=1 gen=1
form A:8
chords A: I
track lead sound=patch/lead1 role=lead
patch lead1 = osc saw level=0.6 | filter lp cutoff=1200 res=1 | gain gain1 level=0.8 | delay d1 frames=1000 mix=0.2 feedback=0.3 | param bright = filter1.cutoffHz range=400..6000 curve=exp default=2000 | param loud = gain1.level range=0..2 | param tail = d1.frames range=1000..2001
macro lead.bright = sound.cutoff range=0..1
macro lead.loud = sound.level range=0..1 default=1
macro lead.tail = sound.mix range=0..1 default=0.5
lead A line "1 - - -"
`;

    const score = ScoreParser.parse({ text });
    const compiled = RenderPlanCompiler.compile({ score, performed: ExpansionEngine.expand(score), dependencies: [] });
    const instrument = compiled.plan.tracks.find((entry) => entry.id === "lead")?.instrument;
    const params = instrument?.params as { nodes?: Array<{ kind: string; id: string; cutoffHz?: number; level?: number; frames?: number }>; macros?: unknown[] } | undefined;
    const filter = params?.nodes?.find((node) => node.id === "filter1");
    const gain = params?.nodes?.find((node) => node.id === "gain1");
    const delay = params?.nodes?.find((node) => node.id === "d1");

    expect(instrument?.kind).toBe("patch");
    expect(filter?.cutoffHz).toBeCloseTo(2_000, 3);
    expect(gain?.level).toBe(2);
    expect(delay?.frames).toBe(1_501);
    expect(params?.macros).toBeUndefined();
  });

  it("keeps the semantic default bindings for undeclared patch macros", () => {
    const text = `song tempo=120 key=C:major meter=4/4 seed=1 gen=1
form A:8
chords A: I
track lead sound=patch/lead1 role=lead
patch lead1 = osc saw level=0.6 | filter lp cutoff=1200 res=1 | gain gain1 level=0.8 | param loud = gain1.level range=0..2
macro lead.air = sound.cutoff range=0..1 default=0.5
lead A line "1 - - -"
`;

    const score = ScoreParser.parse({ text });
    const compiled = RenderPlanCompiler.compile({ score, performed: ExpansionEngine.expand(score), dependencies: [] });
    const instrument = compiled.plan.tracks.find((entry) => entry.id === "lead")?.instrument;
    const params = instrument?.params as { nodes?: Array<{ kind: string; id: string; cutoffHz?: number }> } | undefined;
    const filter = params?.nodes?.find((node) => node.id === "filter1");

    expect(instrument?.kind).toBe("patch");
    expect(filter?.cutoffHz).toBeCloseTo(20 * Math.sqrt(1_000), 3);
  });

  it("binds and writes a param declaration on a zzfx field", () => {
    const text = `song tempo=120 key=C:major meter=4/4 seed=1 gen=1
form A:8
chords A: I
track lead sound=patch/lead1 role=lead
patch lead1 = zzfx zap v=1 freq=440 | param tune = zap.frequency range=200..800
macro lead.tune = sound.cutoff range=0..1 default=1
lead A line "1 - - -"
`;

    const score = ScoreParser.parse({ text });
    const compiled = RenderPlanCompiler.compile({ score, performed: ExpansionEngine.expand(score), dependencies: [] });
    const params = compiled.plan.tracks.find((entry) => entry.id === "lead")?.instrument.params as { nodes?: Array<{ kind: string; id: string; params?: { frequency?: number } }> } | undefined;
    const zap = params?.nodes?.find((node) => node.id === "zap");

    expect(zap?.kind).toBe("zzfx");
    expect(zap?.params?.frequency).toBe(800);
  });

  it("keeps the plan hash stable when only a param range changes", () => {
    const scoreText = (range: string) =>
      `song tempo=120 key=C:major meter=4/4 seed=1 gen=1
form A:8
chords A: I
track lead sound=patch/lead1 role=lead
patch lead1 = osc saw level=0.6 | filter lp cutoff=1200 res=1 | param bright = filter1.cutoffHz range=${range} curve=exp default=2000
lead A line "1 - - -"
`;

    const first = compile(scoreText("400..6000"));
    const second = compile(scoreText("300..9000"));

    expect(second.hash).toBe(first.hash);
    expect(JSON.stringify(second.tracks[0]?.instrument.params)).toBe(JSON.stringify(first.tracks[0]?.instrument.params));
  });

  it("resolves sfx variant references deterministically", () => {
    const recipe = "osc sine level=0.8 | gain level=0.9 | env amp a=0.001 d=0.05 s=0 r=0.04 -> amp | vary osc1.fineCents range=-20..20";
    const sounds = new Map([["ui-click", recipe]]);

    const scoreText = (reference: string) =>
      `song tempo=120 key=C:major meter=4/4 seed=1 gen=1
form A:1
chords A: I
track t sound=${reference} role=fx
t A line "1"
`;

    const compileSound = (reference: string) => {
      const score = ScoreParser.parse({ text: scoreText(reference) });
      const performed = ExpansionEngine.expand(score);

      return RenderPlanCompiler.compile({ score, performed, dependencies: [], sounds }).plan;
    };

    const variant = compileSound("sfx/ui-click@7:3");
    const again = compileSound("sfx/ui-click@7:3");
    const other = compileSound("sfx/ui-click@7:4");

    expect(variant.hash).toBe(again.hash);
    expect(other.hash).not.toBe(variant.hash);
    expect(variant.tracks[0]?.instrument.kind).toBe("patch");
  });
});
