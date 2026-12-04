import { describe, expect, it } from "vitest";

import { GearLibrary } from "@/Application/Gear/Models/GearLibrary";
import { GearNames } from "@/Application/Gear/Models/GearNames";
import { GearSearch } from "@/Application/Gear/Models/GearSearch";
import { PreferencesServiceFactory } from "@/Application/Preferences/Models/PreferencesServiceFactory";
import { FakeGearLibraryPort } from "@test/Fakes/FakeGearLibraryPort";
import { memoryPreferenceRepository } from "@test/Fakes/FakeMcpServerController";
import { gearEntry } from "@test/Fakes/GearEntryFixture";

const PLEXI = gearEntry("amp", "/docs/NoDAW/Amps/Marshall/Plexi Crunch.nam", {
  amp: {
    architecture: "WaveNet",
    sampleRate: 48_000,
    loudness: -20,
    inputLevelDbu: 12,
    outputLevelDbu: null,
    gain: 0.6,
    name: null,
    modeledBy: "Ann",
    gearType: "amp",
    gearMake: "Marshall",
    gearModel: "1959 Super Lead",
    toneType: "crunch",
    inputs: 1,
    outputs: 1,
    sizes: [],
  },
});

describe("GearLibrary", () => {
  it("scans the default, the user's and the gear packs' folders and gives every file a stable id", async () => {
    const port = new FakeGearLibraryPort({
      "/docs/NoDAW/Amps": [PLEXI, gearEntry("cab", "/docs/NoDAW/Amps/V30 SM57.wav")],
      "/packs/cabinets-cc0": [gearEntry("cab", "/packs/cabinets-cc0/gear/v30.wav")],
    });

    const preferences = PreferencesServiceFactory.create(memoryPreferenceRepository());
    const pack = { path: "/packs/cabinets-cc0", gear: [{ kind: "cab" as const, path: "gear/v30.wav", name: "V30 SM57", tags: ["4x12"] }] };
    const library = new GearLibrary(port, preferences, () => [pack]);

    await library.start();
    await library.addFolder("/music/irs");

    expect(port.scanned.at(-1)).toEqual(["/docs/NoDAW/Amps", "/music/irs", "/packs/cabinets-cc0"]);
    const id = (base: string, path: string): string => `${base}-${GearNames.pathTag(path)}`;

    expect(library.snapshot().items.map((item) => item.id)).toEqual([
      id("amp/plexi-crunch", PLEXI.path),
      id("cab/v30-sm57", "/docs/NoDAW/Amps/V30 SM57.wav"),
      id("cab/v30-sm57", "/packs/cabinets-cc0/gear/v30.wav"),
    ]);

    expect(GearSearch.search(library.snapshot().items, { text: "4x12", kind: "cab", limit: 5 }).map((item) => item.path)).toEqual(["/packs/cabinets-cc0/gear/v30.wav"]);
    expect((await preferences.getGear()).folders).toEqual(["/music/irs"]);

    port.picked = [gearEntry("amp", "/elsewhere/Bass DI.nam")];

    const bass = id("amp/bass-di", "/elsewhere/Bass DI.nam");

    expect((await library.pickFiles()).map((item) => item.id)).toEqual([bass]);
    expect(library.item(bass)?.path).toBe("/elsewhere/Bass DI.nam");
  });

  it("finds captures by what they say about themselves and describes them for the agent", () => {
    const items = [{ ...PLEXI, id: "amp/plexi-crunch" }, { ...gearEntry("amp", "/a/Clean Twin.nam"), id: "amp/clean-twin" }];

    expect(GearSearch.search(items, { text: "marshall crunch", kind: "amp", limit: 5 }).map((item) => item.id)).toEqual(["amp/plexi-crunch"]);
    expect(GearSearch.search(items, { text: "", kind: "cab", limit: 5 })).toEqual([]);
    expect(GearSearch.describe(items[0]!)).toBe("amp/plexi-crunch — Plexi Crunch (Marshall 1959 Super Lead, amp, crunch, by Ann, WaveNet)");
  });
});

describe("GearNames", () => {
  it("makes readable slugs, content-addressed assets and free aliases", async () => {
    expect(GearNames.slug("Plexi Crunch (SM57) #2.nam")).toBe("plexi-crunch-sm57-2-nam");
    expect(GearNames.slug("Ünïcode Cab")).toBe("unicode-cab");
    expect(GearNames.slug("---")).toBe("file");
    expect(await GearNames.asset({ kind: "cab", name: "V30 SM57" }, new Uint8Array([1, 2, 3]))).toBe("cab-039058c6-v30-sm57.wav");
    expect(GearNames.alias("4x12 V30", new Set())).toBe("g-4x12-v30");
    expect(GearNames.alias("Plexi", new Set(["plexi", "plexi-2"]))).toBe("plexi-3");
    expect(GearNames.alias("Default", new Set())).toBe("default-1");
  });
});
