import path from "node:path";
import { pathToFileURL } from "node:url";

import { describe, expect, it } from "vitest";

import { SFX_LIBRARY_PACK_BY_CATEGORY } from "@/Application/Content/Config/SfxLibraryConfig";

type OneShotModule = { ONESHOT_PACKS: readonly { id: string; library?: boolean; categories?: readonly { category: string }[] }[] };

describe("SFX library packs", () => {
  it("match the content catalog's library packs category by category", async () => {
    const catalogue = (await import(pathToFileURL(path.resolve("scripts/content/catalog/oneshots.mjs")).href)) as OneShotModule;
    const built = Object.fromEntries(catalogue.ONESHOT_PACKS.filter((pack) => pack.library === true).flatMap((pack) => (pack.categories ?? []).map((spec) => [spec.category, pack.id])));

    expect(built).toEqual(SFX_LIBRARY_PACK_BY_CATEGORY);
  });
});
