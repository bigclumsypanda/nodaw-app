import { describe, expect, it } from "vitest";

import { SoundPresetCatalog } from "@/Application/Audio/Config/SoundPresets";
import { ContentCatalog } from "@/Application/Content/Models/ContentCatalog";

import { AppContentRoot } from "./Bench/AppContentRoot";
import { SOUND_SEARCH_REVIEW_QUERIES } from "./Bench/Config/SoundSearchReviewConfig";
import { InstalledContentCatalog } from "./Bench/InstalledContentCatalog";

const enabled = process.env["NODAW_SEARCH_REVIEW"] === "1";

describe.skipIf(!enabled)("sound search review", () => {
  it("leads every realistic request with the sound it names", () => {
    const content = new ContentCatalog(InstalledContentCatalog.load(AppContentRoot.resolve()));
    const misses: string[] = [];

    for (const { query, top, count = 3 } of SOUND_SEARCH_REVIEW_QUERIES) {
      const found = SoundPresetCatalog.search(query, content);
      const leaders = found.slice(0, count).map((preset) => preset.id);

      process.stdout.write(`${query}: ${found.slice(0, 6).map((preset) => `${preset.id}[${SoundPresetCatalog.tierRank(preset)}]`).join(", ")}\n`);

      if (top !== undefined && (leaders.length < count || leaders.some((id) => !top.test(id)))) {
        misses.push(`${query}: ${leaders.join(", ")}`);
      }
    }

    expect(misses).toEqual([]);
  });
});
