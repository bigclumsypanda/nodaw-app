import { describe, expect, it } from "vitest";

import { ContentCatalog } from "@/Application/Content/Models/ContentCatalog";
import { InstrumentAuditionPlans } from "@/Application/Content/Models/InstrumentAuditionPlans";
import { contentPackFixture } from "@test/Fakes/ContentPackFixture";

const HORN = { id: "audition-brass/horn", name: "Horn Solo", path: "sfz/horn.sfz", roles: ["lead"], tags: ["horn"], description: "", gainDb: 0, playableRange: [40, 76] as const };

const KIT = {
  id: "audition-brass/kit",
  name: "Kit",
  path: "sfz/kit.sfz",
  roles: ["drums"],
  tags: ["drums"],
  description: "",
  gainDb: 0,
  drumMap: { k: { notes: [36] }, s: { notes: [38] }, h: { notes: [42] } },
};

const PACK = contentPackFixture({ id: "audition-brass", name: "Audition brass", instruments: [HORN, KIT] });

describe("InstrumentAuditionPlans", () => {
  it("plays a pitched instrument's phrase inside its range through its own sound", () => {
    const plan = InstrumentAuditionPlans.of(HORN, new ContentCatalog([PACK]));
    const track = plan.tracks[0];
    const notes = plan.events.flatMap((event) => (event.kind.kind === "noteOn" ? [event.kind.pitch] : []));

    expect(track?.instrument.kind).toBe("sfizz");
    expect(Math.min(...notes)).toBe(48);
    expect(Math.max(...notes)).toBe(60);
  });

  it("plays a kit a groove and refuses an instrument whose pack is not there", () => {
    const plan = InstrumentAuditionPlans.of(KIT, new ContentCatalog([PACK]));

    expect(plan.events.length).toBeGreaterThan(16);
    expect(() => InstrumentAuditionPlans.of(HORN, ContentCatalog.EMPTY)).toThrow();
  });
});
