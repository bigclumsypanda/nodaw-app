import fs from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { PATCH_RANGES, PATCH_RECIPE_LIMITS } from "@/Application/Audio/Config/PatchRecipeRanges";

// The Rust test writes this fixture from `crates/dsp/src/patch/params.rs` constants; never edit it by hand.
describe("patch range parity", () => {
  it("mirrors the engine ranges exported by the Rust validator", () => {
    const fixture = JSON.parse(fs.readFileSync(path.resolve(__dirname, "patch-ranges.fixture.json"), "utf8")) as {
      limits: { maxNodes: number; maxSources: number; maxDelayFrames: number };
      [kind: string]: unknown;
    };

    expect(fixture.limits).toEqual({
      maxNodes: PATCH_RECIPE_LIMITS.maxNodes,
      maxSources: PATCH_RECIPE_LIMITS.maxSources,
      maxDelayFrames: PATCH_RECIPE_LIMITS.maxDelayFrames,
    });

    for (const [kind, parameters] of Object.entries(PATCH_RANGES)) {
      for (const [parameter, range] of Object.entries(parameters)) {
        const exported = (fixture[kind] as Record<string, number[] | undefined>)[parameter];

        expect(exported, `${kind}.${parameter}`).toBeDefined();

        if (exported === undefined) {
          continue;
        }

        expect(Math.abs(exported[0]! - range[0]), `${kind}.${parameter}.min`).toBeLessThan(1e-4);
        expect(Math.abs(exported[1]! - range[1]), `${kind}.${parameter}.max`).toBeLessThan(1e-4);
      }
    }
  });
});
