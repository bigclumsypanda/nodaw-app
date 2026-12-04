import { describe, expect, it } from "vitest";

import { PluginSoundCodec } from "@/Application/Projects/ProjectFiles/Models/PluginSoundCodec";
import { ProjectFileSerializer } from "@/Application/Projects/ProjectFiles/Models/ProjectFileSerializer";
import { ProjectFileFactory } from "@/Domain/Project/Models/ProjectFileFactory";
import { ProjectSongEdits } from "@/Domain/Project/Models/ProjectSongEdits";
import { WARM_TONE } from "@test/PluginFixtures";

describe("plugin sounds in the project file", () => {
  it("round-trips plugin sounds, the plugin lock, a song's freezes and portability", () => {
    const created = ProjectFileFactory.create({ name: "Plugins" });
    const frozen = ProjectSongEdits.withFrozen(created, "s1", [{ track: "lead", hash: "b".repeat(64), fingerprint: "0123abcd", frames: 96_000 }], created.createdAt);

    const project = {
      ...frozen,
      pluginSounds: [WARM_TONE],
      plugins: [{ id: WARM_TONE.pluginId, version: "1.0.0", vendor: "NoDAW tests", name: "Test Tone", format: "clap" as const }],
      portable: "small" as const,
    };

    const entries = ProjectFileSerializer.toEntries(project);

    expect(entries.plugins?.map((entry) => entry.name)).toEqual(["tone/warm.json"]);
    expect(ProjectFileSerializer.fromEntries(entries)).toEqual(project);
  });

  it("keeps a sound's articulation map and refuses one with a name NoDAW does not know", () => {
    const articulations = {
      articulations: { "palm-mute": { title: "PM", outputs: [{ type: "note" as const, key: 25, velocity: 90, channel: 0, hold: true }] } },
      defaultName: "palm-mute",
      source: "manual" as const,
    };

    const encoded = PluginSoundCodec.encode({ ...WARM_TONE, articulations });

    expect(PluginSoundCodec.decode(encoded)).toEqual({ ...WARM_TONE, articulations });
    expect(PluginSoundCodec.encode(WARM_TONE).text).not.toContain("articulations");

    expect(() => PluginSoundCodec.decode({ ...encoded, text: encoded.text.replace('"palm-mute":{', '"chug":{').replace('"defaultName":"palm-mute"', '"defaultName":null') })).toThrow(
      "not an articulation NoDAW knows",
    );
  });

  it("keeps an SFZ instrument's playable range and refuses an inverted one", () => {
    const encoded = PluginSoundCodec.encode({ ...WARM_TONE, playableRange: [55, 96] });

    expect(PluginSoundCodec.decode(encoded)).toEqual({ ...WARM_TONE, playableRange: [55, 96] });
    expect(() => PluginSoundCodec.decode({ ...encoded, text: encoded.text.replace("[55,96]", "[96,55]") })).toThrow("invalid playable range");
  });

  it("keeps a plugin sound's expression controller and refuses a 14-bit one above CC31", () => {
    const encoded = PluginSoundCodec.encode({ ...WARM_TONE, expression: { cc: 2, fine: true } });

    expect(PluginSoundCodec.decode(encoded)).toEqual({ ...WARM_TONE, expression: { cc: 2, fine: true } });
    expect(PluginSoundCodec.encode(WARM_TONE).text).not.toContain("expression");
    expect(() => PluginSoundCodec.decode({ ...encoded, text: encoded.text.replace('"cc":2', '"cc":40') })).toThrow("invalid expression controller");
  });

  it("refuses malformed plugin sound files", () => {
    const valid = PluginSoundCodec.encode(WARM_TONE);

    const broken = [
      { ...valid, name: "Tone/warm.json" },
      { ...valid, text: valid.text.replace('"loud"', "null").replace('"file":null', '"file":null') },
      { ...valid, text: valid.text.replace('"1":0.8', '"cutoff":0.8') },
      { ...valid, text: valid.text.replace("a".repeat(64), "not-a-hash") },
      { ...valid, text: valid.text.replace("{", '{"gui":true,') },
    ];

    for (const entry of broken) {
      expect(() => PluginSoundCodec.decode(entry), entry.name + entry.text).toThrow();
    }
  });
});
