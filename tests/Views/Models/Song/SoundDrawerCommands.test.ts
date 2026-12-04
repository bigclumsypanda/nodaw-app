import { describe, expect, it } from "vitest";

import { SoundDrawerCommands } from "@/Views/Models/Song/Models/SoundDrawerCommands";

describe("SoundDrawerCommands", () => {
  it("declares a chain control under a macro name the track does not use yet", () => {
    const control = { name: "drive", target: "sound.drive", value01: 0.35 };

    expect(SoundDrawerCommands.declareChainControl("g", control, 0.4, new Set())).toEqual([
      { kind: "setMacro", track: "g", name: "drive", target: "sound.drive", range: "0..1", curve: null, defaultValue: "0.4" },
    ]);

    expect(SoundDrawerCommands.declareChainControl("g", control, 0.4, new Set(["drive", "chain_drive", "chain_drive_2"]))[0]).toMatchObject({ name: "chain_drive_3" });
  });
});
