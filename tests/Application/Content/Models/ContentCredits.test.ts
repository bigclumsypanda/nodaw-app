import { describe, expect, it } from "vitest";

import { ContentCatalog } from "@/Application/Content/Models/ContentCatalog";
import { ContentCredits } from "@/Application/Content/Models/ContentCredits";

import { contentPackFixture } from "@test/Fakes/ContentPackFixture";

describe("ContentCredits", () => {
  it("lists every locked pack with its license, the attribution deed link and source", () => {
    const catalog = new ContentCatalog([contentPackFixture()]);
    const credits = ContentCredits.build([{ id: "salamander", version: "3.0.0", hash: "f".repeat(64) }], catalog);

    expect(credits).toContain("Content credits");
    expect(credits).toContain("Salamander Grand Piano V3 3.0.0 — CC-BY-3.0 (https://creativecommons.org/licenses/by/3.0/), adapted for NoDAW, Alexander Holm");
    expect(credits).toContain("https://example.com/salamander");
  });

  it("returns null when no attributed pack was used", () => {
    const catalog = new ContentCatalog([contentPackFixture()]);

    expect(ContentCredits.build([], catalog)).toBeNull();
    expect(ContentCredits.build([{ id: "unknown", version: "1", hash: "x" }], catalog)).toBeNull();
    expect(ContentCredits.build([{ id: "salamander", version: "3", hash: "x" }], ContentCatalog.EMPTY)).toBeNull();
  });
});
