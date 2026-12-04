import path from "node:path";
import { pathToFileURL } from "node:url";

import { describe, expect, it } from "vitest";

type Tuning = { retuneRegions: (text: string, corrections: Readonly<Record<number, number>>) => string; sfzKey: (value: string) => number | null };

async function tuning(): Promise<Tuning>
{
  return (await import(pathToFileURL(path.resolve("scripts/content/sfz-tuning.mjs")).href)) as Tuning;
}

describe("SFZ tuning corrections", () => {
  it("reads key centers written as note names, c4 being 60", async () => {
    const { sfzKey } = await tuning();

    expect(["e2", "F#2", "gb2", "c4", "b1", "64", "c-1", "x9"].map(sfzKey)).toEqual([40, 42, 42, 60, 35, 64, 0, null]);
  });

  it("corrects the regions of a measured center whether it is a number or a note name, and only those", async () => {
    const { retuneRegions } = await tuning();
    const text = "<group> tune=4\n<region> sample=a.flac pitch_keycenter=e2\n<region> sample=b.flac pitch_keycenter=40\n<region> sample=c.flac pitch_keycenter=f2\n<region> sample=d.flac\n";

    expect(retuneRegions(text, { 40: -13 })).toBe(
      "<group> tune=4\n<region> sample=a.flac pitch_keycenter=e2\ntune=-9\n<region> sample=b.flac pitch_keycenter=40\ntune=-9\n<region> sample=c.flac pitch_keycenter=f2\n<region> sample=d.flac\n",
    );
  });
});
