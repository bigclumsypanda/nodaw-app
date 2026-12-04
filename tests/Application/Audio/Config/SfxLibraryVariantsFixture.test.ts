import fs from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { SfxVariantPlanner } from "@/Application/Agents/Models/SfxVariantPlanner";
import { SfxLibraryRecipe } from "@/Application/Audio/Models/SfxLibraryRecipe";
import type { PatchParams } from "@/Application/Audio/Types/PatchParams";
import { ContentCatalog } from "@/Application/Content/Models/ContentCatalog";
import { contentPackFixture } from "@test/Fakes/ContentPackFixture";

const FIXTURE = path.resolve(__dirname, "sfx-library-variants.fixture.json");
const SOUND = "sfx/lib/impact/test-hit";

const content = new ContentCatalog([contentPackFixture({
  id: "sfx-impacts",
  name: "SFX Library: Impacts",
  license: { id: "CC0-1.0", author: "Kenney", source: "https://kenney.nl" },
  instruments: [{
    id: "sfx-impacts/impact-test-hit",
    name: "Test hit",
    path: "impact-test-hit.sfz",
    roles: ["fx"],
    tags: ["impact"],
    description: "A test hit.",
    gainDb: 0,
    portable: true,
    sample: "samples/hit.wav",
    category: "impact",
  }],
})]);

describe("SFX library variants fixture", () => {
  it("resolves the recorded source and matches the fixture (regenerate with UPDATE_PRESET_FIXTURE=1)", () => {
    const expanded = SfxVariantPlanner.expand(SfxLibraryRecipe.text(SOUND), 7, 6, { content, samples: new Set() });

    if (!expanded.ok) {
      throw new Error(expanded.error);
    }

    const plans = expanded.entries.map((entry) => entry.plan);
    const sources = plans.map((plan) => (plan.tracks[0]?.instrument.params as PatchParams).nodes.find((node) => node.kind === "sample"));

    expect(sources.every((node) => node?.kind === "sample" && node.path === "sfx-impacts/samples/hit.wav")).toBe(true);
    expect(plans[0]?.dependencies.map((dependency) => dependency.id)).toEqual(["sfx-impacts"]);
    expect(new Set(expanded.entries.map((entry) => entry.text)).size).toBe(6);

    if (process.env["UPDATE_PRESET_FIXTURE"] === "1" || !fs.existsSync(FIXTURE)) {
      fs.writeFileSync(FIXTURE, `${JSON.stringify({ variants: plans })}\n`, "utf8");
    }

    expect(JSON.parse(fs.readFileSync(FIXTURE, "utf8"))).toEqual(JSON.parse(JSON.stringify({ variants: plans })));
  });

  it("drops a library source whose pack is missing and reports it", () => {
    const expanded = SfxVariantPlanner.expand(SfxLibraryRecipe.text("sfx/lib/scifi/laser-small-1"), 7, 2, { content, samples: new Set() });

    expect(expanded.ok ? "" : expanded.error).toContain("not an installed library sound");
  });
});
