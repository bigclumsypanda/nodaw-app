import { describe, expect, it } from "vitest";

import { ContentCatalog } from "@/Application/Content/Models/ContentCatalog";
import { contentIndexPackFixture } from "@test/Fakes/ContentIndexPackFixture";
import { contentPackFixture } from "@test/Fakes/ContentPackFixture";

describe("ContentCatalog", () => {
  it("reports installed packs as inventory entries", () => {
    const catalog = new ContentCatalog([contentPackFixture()]);

    expect(catalog.lookup("salamander")).toEqual({ id: "salamander", version: "3.0.0", hash: "f".repeat(64) });
    expect(catalog.lookup("missing")).toBeNull();
  });

  it("resolves manifest instruments and skips broken packs", () => {
    const catalog = new ContentCatalog([contentPackFixture({ error: "invalid manifest" })]);

    expect(catalog.list()).toHaveLength(0);
    expect(catalog.instrument("salamander/grand")).toBeNull();

    const healthy = new ContentCatalog([contentPackFixture()]);
    const resolved = healthy.instrument("salamander/grand");

    expect(resolved?.pack.id).toBe("salamander");
    expect(resolved?.instrument.path).toBe("Salamander Grand Piano V3.sfz");
    expect(healthy.instruments()).toHaveLength(1);
  });

  it("leaves disabled packs out, keeps not-offered packs playable and offers indexed packs that are not installed", () => {
    const sax = contentIndexPackFixture();

    const catalog = new ContentCatalog([contentPackFixture(), contentPackFixture({ id: "drums", instruments: [] })], {
      index: [sax, contentIndexPackFixture({ id: "salamander" }), contentIndexPackFixture({ id: "hidden" })],
      notOffered: ["salamander", "hidden"],
      disabled: ["drums"],
    });

    expect(catalog.lookup("drums")).toBeNull();
    expect(catalog.instrument("salamander/grand")).not.toBeNull();
    expect(catalog.offered("salamander")).toBe(false);
    expect(catalog.installable()).toEqual([sax]);
  });

  it("can have a model that is installed or runs on this computer, and no other", () => {
    const lyrics = { id: "analysis/lyrics", name: "Lyrics", kind: "lyrics" as const, version: "1", description: "" };
    const installed = [contentPackFixture({ id: "analysis", instruments: [], models: [lyrics] })];
    const mac = new ContentCatalog(installed, { index: [], notOffered: [], disabled: [], modelKinds: ["perception", "music-analysis", "vocal-separation"] });

    expect(mac.obtainable("music-analysis")).toBe(true);
    expect(mac.obtainable("lyrics")).toBe(true);
    expect(mac.obtainable("sfx-generator")).toBe(false);
    expect(new ContentCatalog([]).obtainable("sfx-generator")).toBe(true);
  });
});
