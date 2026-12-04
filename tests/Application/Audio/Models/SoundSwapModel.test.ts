import { describe, expect, it } from "vitest";

import { SoundPresetCatalog } from "@/Application/Audio/Config/SoundPresets";
import { PlaybackFormParts } from "@/Application/Audio/Models/PlaybackFormParts";
import { SoundSwapModel } from "@/Application/Audio/Models/SoundSwapModel";
import { ContentCatalog } from "@/Application/Content/Models/ContentCatalog";
import { ExpansionEngine } from "@/Domain/Music/Expansion/Models/ExpansionEngine";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import { SoundAuditionPart } from "@/Views/Models/Song/Models/SoundAuditionPart";
import { contentPackFixture } from "@test/Fakes/ContentPackFixture";
import { EXAMPLE_SCORE } from "@test/ScoreFixtures";

const score = ScoreParser.parse({ text: EXAMPLE_SCORE.replace("track lead sound=sfz/vcsl/flute", "track lead sound=fm/kalimba") });
const performed = ExpansionEngine.expand(score);
const content = ContentCatalog.EMPTY;
const presetOf = (id: string) => SoundPresetCatalog.presets.find((preset) => preset.id === id);

describe("SoundSwapModel", () => {
  it("offers only kits for a drum track", () => {
    const kits = new ContentCatalog([
      contentPackFixture({
        id: "rock-kits",
        instruments: [{ id: "rock-kits/kit", name: "Rock kit", path: "kit.sfz", roles: ["drums"], tags: ["kit"], description: "Recorded rock kit.", gainDb: 20, drumMap: { k: { notes: [36] } } }],
      }),
      contentPackFixture(),
    ]);

    const view = SoundSwapModel.build({ score, performed, track: "drums", content: kits });
    const options = [...view.similar, ...view.sameRole];

    expect(view.kit).toBe(true);
    expect(options.map((option) => option.id)).toContain("sfz/rock-kits/kit");
    expect(options.every((option) => option.id === "sfz/rock-kits/kit" || presetOf(option.id)?.drumMap !== undefined)).toBe(true);
  });

  it("puts the same kind of instrument first and keeps the list on the role, measured from the opening sound", () => {
    const view = SoundSwapModel.build({ score, performed, track: "lead", content });
    const similar = view.similar.map((option) => option.id);

    expect(similar).toContain("rings/koto");
    expect(similar).not.toContain("synth/saw-lead");
    expect([...view.similar, ...view.sameRole].every((option) => presetOf(option.id)?.roles.includes("lead") === true)).toBe(true);
    expect(SoundSwapModel.build({ score, performed, track: "lead", content, anchor: "synth/saw-lead" }).similar.map((option) => option.id)).not.toContain("rings/koto");
  });

  it("names what a track plays and the part it is tried on", () => {
    const parts = PlaybackFormParts.build(score, performed);

    expect(SoundSwapModel.describe(score, "pad", content)).toEqual({ name: "Warm pad", source: "synth", pack: null, family: "synth" });
    expect(SoundAuditionPart.of({ track: "lead", parts, performed, selectedPart: { section: "outro", occurrence: 1, variant: null } })?.section).toBe("B");
    expect(SoundAuditionPart.of({ track: "lead", parts, performed, selectedPart: { section: "A", occurrence: 2, variant: null } })?.occurrence).toBe(2);
  });

  it("swaps a layer's sound and keeps its parent and level", () => {
    expect(SoundSwapModel.commands(score, "drums/intense", "drum/kit-trap")).toEqual([{ kind: "setLayer", name: "drums/intense", parent: "drums", level: 2, sound: "drum/kit-trap" }]);
    expect(SoundSwapModel.commands(score, "pad", "synth/glass-pad")).toEqual([{ kind: "setTrack", track: "pad", sound: "synth/glass-pad" }]);
  });
});
