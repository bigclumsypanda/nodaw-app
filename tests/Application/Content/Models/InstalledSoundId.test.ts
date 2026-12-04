import { describe, expect, it } from "vitest";

import { InstalledSoundId } from "@/Application/Content/Models/InstalledSoundId";

const library = {
  id: "sfx-impacts/impact-metal-heavy-1",
  name: "Metal",
  path: "impact-metal-heavy-1.sfz",
  roles: ["fx"],
  tags: [],
  description: "",
  gainDb: 0,
  sample: "samples/a.wav",
  category: "impact",
};

describe("InstalledSoundId", () => {
  it("names recorded library one-shots sfx/lib/<category>/<name> and finds their pack again", () => {
    expect(InstalledSoundId.of(library)).toBe("sfx/lib/impact/metal-heavy-1");
    expect(InstalledSoundId.instrumentId("sfx/lib/impact/metal-heavy-1")).toBe("sfx-impacts/impact-metal-heavy-1");
    expect(InstalledSoundId.packId("sfx/lib/scifi/laser-small-2")).toBe("sfx-scifi");
    expect(InstalledSoundId.instrumentId("sfx/lib/nonsense/x")).toBeNull();
    expect(InstalledSoundId.of({ id: "sonic-pi-kits/house", name: "House", path: "house.sfz", roles: ["drums"], tags: [], description: "", gainDb: 0 })).toBe("sfz/sonic-pi-kits/house");
  });
});
