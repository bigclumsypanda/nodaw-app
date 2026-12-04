import { describe, expect, it } from "vitest";

import { ROOM_BUS_ID } from "@/Application/Audio/Config/AudioPlanConfig";
import { PlaybackQualityReducer } from "@/Application/Audio/Models/PlaybackQualityReducer";
import type { RenderPlan } from "@/Application/Audio/Types/RenderPlan";

function plan(): RenderPlan
{
  return {
    version: 1,
    engine: "0.0.1",
    gen: 1,
    sampleRate: 48_000,
    durationFrames: 48_000,
    tempoMap: { bpm: 120 },
    hash: "original",
    tracks: [{
      id: "lead",
      instrument: { kind: "wavetable", gainDb: 0, params: { voices: 16 } },
      gainDb: 0,
      pan: 0,
      mute: false,
      solo: false,
      bus: "master",
      sends: [],
      inserts: [],
    }, {
      id: "guitar",
      instrument: { kind: "testSine", gainDb: 0, params: {} },
      gainDb: 0,
      pan: 0,
      mute: false,
      solo: false,
      bus: "master",
      sends: [{ bus: "fx", gainDb: -12 }, { bus: ROOM_BUS_ID, gainDb: -18 }],
      inserts: [{ kind: "amp", params: { path: "@project/amps/a.nam", size: 1, mix: 1 } }],
    }],
    buses: [
      { id: "fx", gainDb: 0, pan: 0, mute: false, output: "master", inserts: [{ kind: "reverb", params: { space: "hall", room: 0.5 } }] },
      { id: ROOM_BUS_ID, gainDb: 0, pan: 0, mute: false, output: "master", inserts: [] },
    ],
    master: { gainDb: 0, inserts: [] },
    events: [],
    automation: [],
    dependencies: [],
  } as unknown as RenderPlan;
}

describe("PlaybackQualityReducer", () => {
  it("leaves High alone, drops the room bus for Balanced and plays cheaper effects for Light", () => {
    const original = plan();
    const balanced = PlaybackQualityReducer.reduce(original, "balanced");
    const light = PlaybackQualityReducer.reduce(original, "light");

    expect(PlaybackQualityReducer.reduce(original, "high")).toBe(original);
    expect(balanced.buses.map((bus) => bus.id)).toEqual(["fx"]);
    expect(balanced.tracks[1]?.sends).toEqual([{ bus: "fx", gainDb: -12 }]);
    expect(balanced.tracks[0]?.instrument.params).toEqual({ voices: 16 });
    expect(light.tracks[0]?.instrument.params).toEqual({ voices: 8 });
    expect(balanced.buses[0]?.inserts[0]?.params).toEqual({ space: "hall", room: 0.5 });
    expect(light.buses[0]?.inserts[0]?.params).toEqual({ space: "fdn", room: 0.5 });
    expect(light.tracks[1]?.inserts[0]?.params).toMatchObject({ size: 0 });
    expect(light.hash).not.toBe(original.hash);
  });
});
