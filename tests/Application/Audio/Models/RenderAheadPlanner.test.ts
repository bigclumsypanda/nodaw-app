import { describe, expect, it } from "vitest";

import type { AutoMixTrackContext } from "@/Application/Audio/Interfaces/AutoMixTrackContext";
import type { PreparedTrackLookup } from "@/Application/Audio/Interfaces/PreparedTrackLookup";
import type { RenderAheadReport } from "@/Application/Audio/Interfaces/RenderAheadReport";
import { RenderAheadPlanner } from "@/Application/Audio/Models/RenderAheadPlanner";
import type { PlanEvent } from "@/Application/Audio/Types/PlanEvent";
import type { RenderPlan } from "@/Application/Audio/Types/RenderPlan";
import type { TrackPlan } from "@/Application/Audio/Types/TrackPlan";

const SECOND = 48_000;
const SECTIONS = [0, 10 * SECOND, 20 * SECOND];

function track(id: string, kind: string, inserts: string[]): TrackPlan
{
  return {
    id,
    instrument: { kind, gainDb: 3, params: { path: `${id}.sfz`, node: `track:${id}` } },
    gainDb: -6,
    pan: 0.2,
    mute: false,
    solo: false,
    bus: "music",
    sends: [{ bus: "fx", gainDb: -12 }],
    inserts: inserts.map((kind) => ({ kind, params: {} })),
  };
}

function note(track: string, id: number, on: number, off: number, pitch = 60): PlanEvent[]
{
  return [
    { frame: on, kind: { kind: "noteOn", track, id, pitch, velocity: 100, articulation: null, glide: false } },
    { frame: off, kind: { kind: "noteOff", track, id, pitch } },
  ];
}

function plan(guitarNotes: PlanEvent[]): RenderPlan
{
  return {
    version: 1,
    engine: "0.0.1",
    gen: 1,
    sampleRate: 48_000,
    durationFrames: 30 * SECOND,
    tempoMap: { bpm: 120, changes: [] },
    hash: "",
    tracks: [track("guitar", "sfizz", ["amp", "cab", "eq", "compressor"]), track("pad", "synth", ["eq"])],
    buses: [],
    master: { gainDb: 0, inserts: [] },
    events: [...guitarNotes, ...note("pad", 9, SECOND, 25 * SECOND)].sort((left, right) => left.frame - right.frame),
    automation: [{ track: "guitar", target: { insert: { slot: 3, param: "thresholdDb" } }, points: [] }],
    dependencies: [],
  } as unknown as RenderPlan;
}

const CONTEXTS = new Map<string, AutoMixTrackContext>([
  ["guitar", { role: "lead", mixRole: "lead", instrumentInserts: 2, offsetDb: 0, explicitPan: false, autoOff: false, optedOut: new Set(), parent: null }],
  ["pad", { role: "pad", mixRole: "pad", instrumentInserts: 0, offsetDb: 0, explicitPan: false, autoOff: false, optedOut: new Set(), parent: null }],
]);

function lookup(mode: PreparedTrackLookup["mode"], ready = new Map<string, string>(), live = new Set<string>()): PreparedTrackLookup
{
  return { mode, live: (id) => live.has(id), find: (key) => ready.get(key) ?? null };
}

function apply(target: RenderPlan, contexts: ReadonlyMap<string, AutoMixTrackContext>, sections: readonly number[], prepared: PreparedTrackLookup | null): RenderAheadReport
{
  return RenderAheadPlanner.apply(target, RenderAheadPlanner.candidates(target, contexts, sections, prepared));
}

const GUITAR = [...note("guitar", 1, 2 * SECOND, 3 * SECOND), ...note("guitar", 2, 12 * SECOND, 13 * SECOND), ...note("guitar", 3, 25 * SECOND, 26 * SECOND)];

describe("RenderAheadPlanner", () => {
  it("prepares the heavy tracks section by section, keyed so an edit changes only the sections it reaches", () => {
    const first = apply(plan(GUITAR), CONTEXTS, SECTIONS, lookup("auto"));
    const guitar = first.tracks[0];

    expect(first.tracks.map((entry) => entry.track)).toEqual(["guitar"]);
    expect(guitar?.chain).toBe(2);
    expect(guitar?.request.regions.map((region) => [region.fromFrame, region.toFrame])).toEqual([[0, 10 * SECOND], [10 * SECOND, 20 * SECOND], [20 * SECOND, 30 * SECOND]]);
    expect(guitar?.request.plan.tracks).toEqual([expect.objectContaining({ gainDb: 0, pan: 0, bus: "master", sends: [], inserts: [{ kind: "amp", params: {} }, { kind: "cab", params: {} }] })]);
    expect(guitar?.request.plan.events.every((event) => event.kind.track === "guitar")).toBe(true);

    const moved = [...note("guitar", 1, 2 * SECOND, 3 * SECOND), ...note("guitar", 2, 12 * SECOND, 13 * SECOND, 62), ...note("guitar", 3, 25 * SECOND, 26 * SECOND)];
    const edited = apply(plan(moved), CONTEXTS, SECTIONS, lookup("auto")).tracks[0];
    const changed = edited?.request.regions.map((region, index) => region.key !== guitar?.request.regions[index]?.key);

    expect(changed).toEqual([false, true, false]);
    expect(edited?.request.key).not.toBe(guitar?.request.key);

    const held = apply(plan([...GUITAR, ...note("guitar", 4, 9 * SECOND, 11 * SECOND)]), CONTEXTS, SECTIONS, lookup("auto")).tracks[0];
    const ringing = apply(plan([...GUITAR, ...note("guitar", 4, 14 * SECOND, 16 * SECOND)]), CONTEXTS, SECTIONS, lookup("auto")).tracks[0];

    const pedal = apply(
      plan([...GUITAR, { frame: 4 * SECOND, kind: { kind: "control", track: "guitar", controller: 64, value: 127 } }, {
        frame: 21 * SECOND,
        kind: { kind: "control", track: "guitar", controller: 64, value: 0 },
      }]),
      CONTEXTS,
      SECTIONS,
      lookup("auto"),
    ).tracks[0];

    const cuts = (entry: typeof held): number[] => entry?.request.regions.map((region) => region.fromFrame) ?? [];

    expect(cuts(held)).toEqual([0, 20 * SECOND]);
    expect(cuts(ringing)).toEqual([0, 10 * SECOND]);
    expect(cuts(pedal)).toEqual([0]);
  });

  it("keeps a track's keys when an edit elsewhere renumbers the song's note ids", () => {
    const renumbered = GUITAR.map((event) => event.kind.kind === "noteOn" || event.kind.kind === "noteOff" ? { ...event, kind: { ...event.kind, id: event.kind.id + 40 } } : event);
    const before = apply(plan(GUITAR), CONTEXTS, SECTIONS, lookup("auto")).tracks[0];
    const after = apply(plan(renumbered), CONTEXTS, SECTIONS, lookup("auto")).tracks[0];

    expect(after?.request.regions.map((region) => region.key)).toEqual(before?.request.regions.map((region) => region.key));
    expect(after?.request.key).toBe(before?.request.key);
  });

  it("cuts a drum track at every section with a longer warm-up, so an edit renders only its section", () => {
    const drums = new Map<string, AutoMixTrackContext>([["guitar", { ...CONTEXTS.get("guitar")!, role: "drums", mixRole: "drums" }]]);
    const busy = [...GUITAR, ...note("guitar", 5, 9.5 * SECOND, 9.6 * SECOND), ...note("guitar", 6, 19.5 * SECOND, 19.6 * SECOND)];
    const first = apply(plan(busy), drums, SECTIONS, lookup("auto")).tracks[0];

    expect(first?.request.regions.map((region) => region.fromFrame)).toEqual([0, 10 * SECOND, 20 * SECOND]);
    expect(first?.request.preRollFrames).toBe(6 * SECOND);
    expect(apply(plan(busy), CONTEXTS, SECTIONS, lookup("auto")).tracks[0]?.request.regions.map((region) => region.fromFrame)).toEqual([0]);

    const edited = apply(plan([...busy, ...note("guitar", 7, 11 * SECOND, 11.1 * SECOND)]), drums, SECTIONS, lookup("auto")).tracks[0];

    expect(edited?.request.regions.map((region, index) => region.key !== first?.request.regions[index]?.key)).toEqual([false, true, false]);
  });

  it("plays a ready stem in place of the instrument and its chain, and keeps the other tracks live", () => {
    const planned = apply(plan(GUITAR), CONTEXTS, SECTIONS, lookup("always"));
    const key = planned.tracks.find((entry) => entry.track === "guitar")?.request.key ?? "";
    const ready = new Map([[key, "@bounced/a.wav"]]);
    const playing = plan(GUITAR);
    const report = apply(playing, CONTEXTS, SECTIONS, lookup("always", ready));

    expect(planned.tracks.map((entry) => entry.track)).toEqual(["guitar", "pad"]);
    expect(report.prepared).toEqual(["guitar"]);
    expect(playing.tracks[0]).toMatchObject({ instrument: { kind: "stem", gainDb: 0, params: { path: "@bounced/a.wav" } }, gainDb: -6, pan: 0.2, sends: [{ bus: "fx", gainDb: -12 }] });
    expect(playing.tracks[0]?.inserts.map((insert) => insert.kind)).toEqual(["eq", "compressor"]);
    expect(playing.automation[0]?.target).toEqual({ insert: { slot: 1, param: "thresholdDb" } });
    expect(playing.tracks[1]?.instrument.kind).toBe("synth");

    expect(apply(plan(GUITAR), CONTEXTS, SECTIONS, lookup("always", ready, new Set(["guitar"]))).tracks.map((entry) => entry.track)).toEqual(["pad"]);

    const automated = plan(GUITAR);

    automated.automation = [{ track: "guitar", target: { insert: { slot: 0, param: "mix" } }, points: [] }] as unknown as RenderPlan["automation"];
    expect(apply(automated, CONTEXTS, SECTIONS, lookup("always")).tracks.map((entry) => entry.track)).toEqual(["pad"]);
    expect(apply(plan(GUITAR), CONTEXTS, SECTIONS, lookup("off")).tracks).toEqual([]);
  });

  it("plays nothing for a track the opening waits for, so its plugin never runs beside its preparation", () => {
    const waiting = plan(GUITAR);
    const report = apply(waiting, CONTEXTS, SECTIONS, { ...lookup("always"), waiting: (id) => id === "guitar" });

    expect(report.tracks.map((entry) => entry.track)).toEqual(["guitar", "pad"]);
    expect(report.prepared).toEqual([]);
    expect(waiting.tracks[0]?.instrument).toEqual({ kind: "clip", gainDb: 0, params: { regions: [] } });
    expect(waiting.tracks[0]?.inserts.map((insert) => insert.kind)).toEqual(["eq", "compressor"]);
    expect(waiting.tracks[1]?.instrument.kind).toBe("synth");
  });
});
