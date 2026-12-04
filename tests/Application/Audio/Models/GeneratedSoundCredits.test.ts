import { describe, expect, it } from "vitest";

import { SfxVariantPlanner } from "@/Application/Agents/Models/SfxVariantPlanner";
import { GeneratedSoundCredits } from "@/Application/Audio/Models/GeneratedSoundCredits";

const RECIPE =
  "generated model=stable-audio-sfx/small-sfx@1.0 seed=7 seconds=2 prompt=door slam\nsample s asset=gen-door-1-0a1b2c3d.wav level=0.5 tune=0 start=0 keytrack=off\nenv amp a=0.0001 d=0.25 s=1 r=20 -> amp";

describe("GeneratedSoundCredits", () => {
  it("credits the model of an exported SFX set from its recipe and from the clips its plans play", () => {
    const planned = SfxVariantPlanner.plans(RECIPE, 7, 2, { content: null, samples: new Set(["gen-door-1-0a1b2c3d.wav"]) });

    if (!planned.ok) {
      throw new Error(planned.error);
    }

    const credit = "Generated sounds: Stable Audio 3 Small SFX, Stability AI Community License — Powered by Stability AI";
    const layered = "osc o sine level=0.2 | sample g asset=gen-door-1-0a1b2c3d.wav level=0.5";

    expect(GeneratedSoundCredits.forSfxExport({ plans: planned.plans, sounds: new Map(), recipe: RECIPE })).toBe(credit);
    expect(GeneratedSoundCredits.forSfxExport({ plans: planned.plans, sounds: new Map([["door-1", RECIPE]]), recipe: layered })).toBe(credit);
    expect(GeneratedSoundCredits.forSfxExport({ plans: [], sounds: new Map(), recipe: "osc o sine level=0.2" })).toBeNull();
  });
});
