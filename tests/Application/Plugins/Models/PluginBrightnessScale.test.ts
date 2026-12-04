import { describe, expect, it } from "vitest";

import { DEFAULT_PLUGIN_BRIGHTNESS, PLUGIN_SOUND_WORDS } from "@/Application/Plugins/Config/PluginSoundWords";
import type { IndexedPreset } from "@/Application/Plugins/Interfaces/IndexedPreset";
import { PluginBrightnessScale } from "@/Application/Plugins/Models/PluginBrightnessScale";
import type { PluginSoundDescriptors } from "@/Application/Ports/Interfaces/PluginSoundMeasure";

function sound(centroidHz: number): PluginSoundDescriptors
{
  return { lufs: -20, centroidHz, attackMs: 5, sustainDb: -6, width: 0.1, noisiness: 0.05, crestDb: 9 };
}

function preset(id: number, role: string, centroidHz: number): IndexedPreset
{
  return {
    id: `plugin/scale/${role}-${id}`,
    pluginId: "org.example.scale",
    name: `${role} ${id}`,
    location: null,
    loadKey: null,
    fileStamp: null,
    category: null,
    tags: [],
    creator: null,
    description: null,
    role,
    descriptors: sound(centroidHz),
  };
}

describe("PluginBrightnessScale", () => {
  it("calls a preset dark or bright among the presets of its role, not by a fixed frequency", () => {
    const basses = Array.from({ length: 50 }, (_, index) => preset(index, "bass", 100 + index * 10));
    const leads = Array.from({ length: 50 }, (_, index) => preset(index, "lead", 1_000 + index * 40));
    const index = { allPresets: () => [...basses, ...leads] };

    const words = (role: string, centroidHz: number): string[] => {
      const scale = PluginBrightnessScale.of(index, role);

      return ["dark", "warm", "bright"].filter((word) => PLUGIN_SOUND_WORDS[word]?.(sound(centroidHz), scale) === true);
    };

    expect(words("bass", 500)).toEqual(["bright"]);
    expect(words("lead", 500)).toEqual(["dark", "warm"]);
    expect(words("bass", 120)).toEqual(["dark", "warm"]);
  });

  it("falls back to the default scale while too few presets are measured", () => {
    expect(PluginBrightnessScale.of({ allPresets: () => [preset(1, "pad", 400)] }, "pad")).toEqual(DEFAULT_PLUGIN_BRIGHTNESS);
  });
});
