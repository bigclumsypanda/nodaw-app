import { describe, expect, it } from "vitest";

import { ContentCatalog } from "@/Application/Content/Models/ContentCatalog";
import { ContentRecommendations } from "@/Application/Content/Models/ContentRecommendations";
import { contentIndexPackFixture } from "@test/Fakes/ContentIndexPackFixture";
import { contentPackFixture } from "@test/Fakes/ContentPackFixture";

describe("ContentRecommendations", () => {
  it("recommends the packs a style card's sounds come from, never share-alike ones", () => {
    const catalog = new ContentCatalog([], {
      index: [contentIndexPackFixture({ id: "mtg-sax" }), contentIndexPackFixture({ id: "vcsl-mallets", tier: "share-alike" }), contentIndexPackFixture({ id: "naked-drums", tier: "core" })],
      notOffered: [],
      disabled: [],
    });

    const card = { body: "- lead: sfz/mtg-sax/tenor, else sfz/vcsl-mallets/vibraphone.", template: { tracks: [{ sound: "sfz/naked-drums/kit" }, { sound: "synth/sub-bass" }] } };

    expect(ContentRecommendations.forStyle(card, catalog).map((pack) => pack.id)).toEqual(["mtg-sax", "naked-drums"]);
    expect(ContentRecommendations.core(catalog).map((pack) => pack.id)).toEqual(["naked-drums"]);
  });

  it("offers an update when the indexed revision differs from the installed one", () => {
    const indexed = contentIndexPackFixture({ id: "salamander", version: "3.0.0" });

    expect(ContentRecommendations.update(contentPackFixture({ revision: "c".repeat(64) }), [indexed])).toBe(indexed);
    expect(ContentRecommendations.update(contentPackFixture({ revision: "a".repeat(64) }), [indexed])).toBeNull();
    expect(ContentRecommendations.update(contentPackFixture(), [indexed])).toBeNull();
  });
});
