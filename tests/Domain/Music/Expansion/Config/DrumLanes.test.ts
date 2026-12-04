import path from "node:path";
import { pathToFileURL } from "node:url";

import { describe, expect, it } from "vitest";

import { DRUM_LANES, GM_DRUM_MAP } from "@/Domain/Music/Expansion/Config/DrumLanes";

describe("drum lane vocabulary", () => {
  it("is the lane table the content scripts write into kit manifests", async () => {
    const script = (await import(pathToFileURL(path.resolve("scripts/content/drum-lanes.mjs")).href)) as { gmDrumMap: () => unknown };

    expect(script.gmDrumMap()).toEqual(GM_DRUM_MAP);
  });

  it("only substitutes lanes that exist", () => {
    const lanes = new Set(Object.keys(DRUM_LANES));

    for (const [lane, spec] of Object.entries(DRUM_LANES)) {
      expect(spec.substitutes.every((substitute) => lanes.has(substitute) && substitute !== lane), lane).toBe(true);
    }
  });
});
