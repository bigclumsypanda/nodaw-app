import fs from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { SoundPresetCatalog } from "@/Application/Audio/Config/SoundPresets";
import { SoundMacroWriter } from "@/Application/Audio/Models/SoundMacroWriter";

const FIXTURE = path.resolve(__dirname, "preset-macros.fixture.json");

describe("preset macro fixture", () => {
  it("matches the curated macros (regenerate with UPDATE_PRESET_FIXTURE=1)", () => {
    const expected = {
      presets: SoundPresetCatalog.presets
        .filter((preset) => preset.requires === undefined && !preset.id.startsWith("sfx/"))
        .map((preset) => ({
          id: preset.id,
          macros: Object.entries(preset.macros)
            .filter(([, binding]) => binding.target !== "sound.space")
            .map(([name, binding]) => {
              const min = structuredClone(preset.instrument);
              const max = structuredClone(preset.instrument);

              SoundMacroWriter.write(min, binding.target, binding.min);
              SoundMacroWriter.write(max, binding.target, binding.max);

              return { name, target: binding.target, min, max };
            }),
        })),
    };

    if (process.env["UPDATE_PRESET_FIXTURE"] === "1" || !fs.existsSync(FIXTURE)) {
      fs.writeFileSync(FIXTURE, `${JSON.stringify(expected, null, 2)}\n`, "utf8");
    }

    const fixture = JSON.parse(fs.readFileSync(FIXTURE, "utf8")) as typeof expected;

    expect(fixture.presets.map((entry) => entry.id)).toEqual(expected.presets.map((entry) => entry.id));

    for (const [index, entry] of fixture.presets.entries()) {
      expect(entry, entry.id).toEqual(expected.presets[index]);
    }
  });
});
