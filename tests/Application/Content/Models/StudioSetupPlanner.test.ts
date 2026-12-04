import { describe, expect, it } from "vitest";

import { StudioSetupPlanner } from "@/Application/Content/Models/StudioSetupPlanner";
import { contentIndexPackFixture } from "@test/Fakes/ContentIndexPackFixture";
import { freePluginEntryFixture } from "@test/Fakes/FreePluginEntryFixture";

const PACKS = [
  contentIndexPackFixture({ id: "setup-core", tier: "core" }),
  contentIndexPackFixture({ id: "setup-recommended", tier: "recommended" }),
  contentIndexPackFixture({ id: "setup-optional", tier: "optional" }),
  contentIndexPackFixture({ id: "setup-shared", tier: "share-alike", license: { id: "CC-BY-SA-4.0", author: "A", source: "" } }),
  contentIndexPackFixture({ id: "setup-cabinets", tier: "optional", instruments: [] }),
  contentIndexPackFixture({ id: "setup-models", tier: "optional", instruments: [], models: [{ id: "m", name: "M", kind: "perception", description: "" }] }),
  contentIndexPackFixture({
    id: "setup-generator",
    tier: "optional",
    instruments: [],
    models: [{ id: "g", name: "G", kind: "sfx-generator", description: "" }],
    acceptance: { summary: "Community license.", documents: [] },
  }),
];

const PLUGINS = [
  freePluginEntryFixture({ id: "setup-free" }),
  freePluginEntryFixture({ id: "setup-eula", terms: "EULA applies." }),
  freePluginEntryFixture({ id: "setup-old-system", compatible: false }),
  freePluginEntryFixture({ id: "setup-installed", installed: "2.0" }),
];

describe("StudioSetupPlanner", () => {
  const items = StudioSetupPlanner.items({ packs: PACKS, plugins: PLUGINS });
  const keys = (preset: "minimal" | "recommended" | "everything"): string[] => [...StudioSetupPlanner.selection(items, preset)].sort();

  it("groups packs by what they hold and offers only plugins this system can load and does not have", () => {
    expect(items.find((item) => item.id === "setup-cabinets")?.group).toBe("gear");
    expect(items.find((item) => item.id === "setup-models")?.group).toBe("models");
    expect(items.filter((item) => item.kind === "plugin").map((item) => item.id)).toEqual(["setup-free", "setup-eula"]);
    expect(items.find((item) => item.id === "setup-free")?.thirdParty).toBe(true);
  });

  it("offers AI models as third-party work whose license is accepted before they download", () => {
    const models = items.find((item) => item.id === "setup-models");

    expect(models).toMatchObject({ thirdParty: true, models: [{ id: "m" }] });
    expect(models?.terms).not.toBeNull();
    expect(items.find((item) => item.id === "setup-core")).toMatchObject({ thirdParty: false, terms: null, models: [] });
  });

  it("fills the one-click choices without share-alike packs or items with terms", () => {
    expect(keys("minimal")).toEqual(["pack:setup-core"]);
    expect(keys("recommended")).toEqual(["pack:setup-cabinets", "pack:setup-core", "pack:setup-recommended", "plugin:setup-free"]);
    expect(keys("everything")).toEqual(["pack:setup-cabinets", "pack:setup-core", "pack:setup-models", "pack:setup-optional", "pack:setup-recommended", "plugin:setup-free"]);
  });

  it("sums sizes and names the terms a selection accepts", () => {
    const selected = new Set(["pack:setup-core", "plugin:setup-eula", "pack:setup-generator"]);
    const totals = StudioSetupPlanner.totals(items, selected);

    expect(totals.count).toBe(3);
    expect(totals.downloadBytes).toBe(2 * 100 * 1024 * 1024 + 2_000_000);
    expect(StudioSetupPlanner.terms(items, selected).map((item) => item.id).sort()).toEqual(["setup-eula", "setup-generator"]);
  });
});
