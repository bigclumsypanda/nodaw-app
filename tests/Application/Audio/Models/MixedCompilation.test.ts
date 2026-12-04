import { describe, expect, it } from "vitest";

import type { MixNeeds } from "@/Application/Audio/Interfaces/MixNeeds";
import type { PreparedTrackLookup } from "@/Application/Audio/Interfaces/PreparedTrackLookup";
import type { RenderAheadTrack } from "@/Application/Audio/Interfaces/RenderAheadTrack";
import { MixedCompilation } from "@/Application/Audio/Models/MixedCompilation";
import type { RenderPlan } from "@/Application/Audio/Types/RenderPlan";

const pad: RenderAheadTrack = { track: "pad", chain: 0, weight: 1, request: { key: "p", plan: {} as RenderPlan, regions: [], preRollFrames: 96_000 } };

const needs = (prepared: readonly string[]): MixNeeds => ({
  automix: { pending: [] } as unknown as MixNeeds["automix"],
  takes: { clips: [], analyses: [], clean: [] },
  renderAhead: { tracks: [pad], prepared },
});

describe("MixedCompilation", () => {
  it("waits for the tracks being prepared and compiles again with their stems", async () => {
    const asked: string[][] = [];
    let ready = false;

    const lookup: PreparedTrackLookup = {
      mode: "auto",
      live: () => false,
      find: () => null,
      prepareNow: (tracks) => {
        asked.push(tracks.map((track) => track.track));
        ready = true;

        return Promise.resolve(true);
      },
    };

    const compiled = await MixedCompilation.settle(() => needs(ready ? ["pad"] : []), (compilation) => compilation, { stems: null, takes: null, prepared: lookup });

    expect(asked).toEqual([["pad"]]);
    expect(compiled.renderAhead?.prepared).toEqual(["pad"]);
  });
});
