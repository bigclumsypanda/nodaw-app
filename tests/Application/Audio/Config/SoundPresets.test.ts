import { describe, expect, it } from "vitest";

import { SoundPresetCatalog } from "@/Application/Audio/Config/SoundPresets";
import { RenderPlanCompiler } from "@/Application/Audio/Models/RenderPlanCompiler";
import { SoundMacroMapper } from "@/Application/Audio/Models/SoundMacroMapper";
import { SoundMacroWriter } from "@/Application/Audio/Models/SoundMacroWriter";
import type { SynthParams } from "@/Application/Audio/Types/SynthParams";
import { ContentCatalog } from "@/Application/Content/Models/ContentCatalog";
import { ExpansionEngine } from "@/Domain/Music/Expansion/Models/ExpansionEngine";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import { MACRO_TARGETS } from "@/Domain/Transactions/Config/MacroTargets";
import { contentPackFixture } from "@test/Fakes/ContentPackFixture";

describe("SoundPresetCatalog", () => {
  it("ships at least one curated sound per vertical-slice role", () => {
    const presets = SoundPresetCatalog.presets;

    expect(presets.length).toBeGreaterThanOrEqual(10);

    for (const preset of presets) {
      expect(preset.description.length).toBeGreaterThan(20);
      expect(preset.tags.length).toBeGreaterThanOrEqual(3);
      const minimal = preset.requires !== undefined || preset.id.startsWith("sfx/");
      expect(Object.keys(preset.macros).length).toBeGreaterThanOrEqual(minimal ? 1 : 3);
      expect(Object.keys(preset.macros).length).toBeLessThanOrEqual(8);
    }

    for (const role of ["bass", "pad", "keys", "lead", "arp", "drums", "fx"]) {
      const matching = presets.filter((preset) => preset.roles.includes(role));

      expect(matching.length, role).toBeGreaterThanOrEqual(1);
    }
  });

  it("ships the expanded library across every role with unique ids", () => {
    const presets = SoundPresetCatalog.presets;
    const ids = presets.map((preset) => preset.id);

    expect(presets.length).toBeGreaterThanOrEqual(90);
    expect(new Set(ids).size).toBe(ids.length);

    for (const role of ["bass", "pad", "keys", "lead", "arp", "fx"]) {
      expect(presets.filter((preset) => preset.roles.includes(role)).length, role).toBeGreaterThanOrEqual(4);
    }
  });

  it("every declared macro changes its instrument across the binding range", () => {
    for (const preset of SoundPresetCatalog.presets) {
      for (const [name, binding] of Object.entries(preset.macros)) {
        if (binding.target === "sound.space") {
          continue;
        }

        const atMin = structuredClone(preset.instrument);
        const atMax = structuredClone(preset.instrument);

        SoundMacroWriter.write(atMin, binding.target, binding.min);
        SoundMacroWriter.write(atMax, binding.target, binding.max);

        expect(JSON.stringify(atMax), `${preset.id}.${name} (${binding.target})`).not.toBe(JSON.stringify(atMin));
      }
    }
  });

  it("every advertised macro target is reachable from scores", () => {
    for (const preset of SoundPresetCatalog.presets) {
      for (const [name, binding] of Object.entries(preset.macros)) {
        expect(MACRO_TARGETS.has(binding.target), `${preset.id}.${name} → ${binding.target}`).toBe(true);
      }
    }
  });

  it("resolves score references and role fallbacks", () => {
    const exact = SoundPresetCatalog.resolve("synth/warm-pad", "pad");

    expect(exact.preset.id).toBe("synth/warm-pad");
    expect(exact.substitution).toBeNull();

    const role = SoundPresetCatalog.resolve(null, "bass");

    expect(role.preset.id).toBe("synth/sub-bass");
    expect(role.substitution).toBeNull();

    const missing = SoundPresetCatalog.resolve("sfz/vcsl/flute", "lead");

    expect(missing.preset.id).toBe("synth/saw-lead");
    expect(missing.substitution).toEqual({ requested: "sfz/vcsl/flute", resolved: "synth/saw-lead", reason: "not-shipped" });

    const unknown = SoundPresetCatalog.resolve("synth/typo-pad", "pad");

    expect(unknown.substitution?.reason).toBe("unknown");
  });

  it("gives a drums part without a sound the first installed recorded kit, Naked Drums before Gogodze", () => {
    const kit = (pack: string) =>
      contentPackFixture({
        id: pack,
        hash: String(pack.length).padStart(64, "0"),
        instruments: [{ id: `${pack}/kit`, name: pack, path: "kit.sfz", roles: ["drums"], tags: ["kit"], description: "Kit.", gainDb: 0 }],
      });

    const drums = (packs: string[]) => SoundPresetCatalog.resolveWithContent(null, "drums", new ContentCatalog(packs.map(kit))).path;

    expect(drums(["karoryfer-drums", "naked-drums"])).toBe("naked-drums/kit.sfz");
    expect(drums(["karoryfer-drums"])).toBe("karoryfer-drums/kit.sfz");
    expect(drums([])).toBeNull();
  });

  it("keeps the drum synth's kits out of search while a recorded kit is installed, playable by id", () => {
    const house = contentPackFixture({
      id: "sonic-pi-kits",
      hash: "1".padStart(64, "0"),
      instruments: [{
        id: "sonic-pi-kits/house",
        name: "House kit",
        path: "house.sfz",
        roles: ["drums"],
        tags: ["kit", "808"],
        description: "Sampled house kit.",
        gainDb: 0,
        drumMap: { k: { notes: [36] } },
      }],
    });

    const content = new ContentCatalog([house]);
    const kits = (found: readonly { readonly id: string }[]) => found.filter((preset) => preset.id.startsWith("drum/kit-")).length;

    expect(kits(SoundPresetCatalog.search("808 drums", content))).toBe(0);
    expect(kits(SoundPresetCatalog.search("808 drums", ContentCatalog.EMPTY))).toBeGreaterThan(0);
    expect(SoundPresetCatalog.available(content).some((preset) => preset.id === "drum/kit-trap")).toBe(true);
    expect(SoundPresetCatalog.resolveWithContent(null, "drums", content).path).toBe("sonic-pi-kits/house.sfz");
  });

  it("searches by id, tags and description with tokenized queries", () => {
    expect(SoundPresetCatalog.search("808").some((preset) => preset.id === "drum/kit-trap")).toBe(true);
    expect(SoundPresetCatalog.search("bell").length).toBeGreaterThan(0);
    expect(SoundPresetCatalog.search("").length).toBe(SoundPresetCatalog.presets.length);
    expect(SoundPresetCatalog.search("warm pad")[0]?.id).toBe("synth/warm-pad");
    expect(SoundPresetCatalog.search("calm piano").some((preset) => preset.id === "synth/e-piano")).toBe(true);
    expect(SoundPresetCatalog.search("zzz nothing").length).toBe(0);
  });

  it("resolves built-in sfx recipes and compiles them to patch instruments", () => {
    const resolved = SoundPresetCatalog.resolve("sfx/coin", "fx");

    expect(resolved.preset.id).toBe("sfx/coin");
    expect(resolved.preset.roles).toContain("fx");
    expect(resolved.substitution).toBeNull();
    expect(resolved.preset.instrument.kind).toBe("patch");
    expect(SoundPresetCatalog.search("coin").some((preset) => preset.id === "sfx/coin")).toBe(true);
    expect(Object.keys(resolved.preset.macros)).toEqual(["level"]);

    const text = `song tempo=120 key=C:major meter=4/4 seed=1 gen=1
form A:1
chords A: I
track t sound=sfx/coin role=fx
t A line "1"
`;

    const score = ScoreParser.parse({ text });
    const compiled = RenderPlanCompiler.compile({ score, performed: ExpansionEngine.expand(score), dependencies: [] });
    const track = compiled.plan.tracks[0];
    const params = track?.instrument.params as { nodes?: Array<{ kind: string; id: string }> } | undefined;

    expect(compiled.warnings).toEqual([]);
    expect(track?.instrument.kind).toBe("patch");
    expect(params?.nodes?.some((node) => node.kind === "zzfx")).toBe(true);
  });

  it("maps macro defaults into the binding ranges", () => {
    const preset = SoundPresetCatalog.resolve("synth/warm-pad", "pad").preset;
    const instrument = structuredClone(preset.instrument);

    SoundMacroMapper.apply(instrument, preset, [
      {
        track: "pad",
        name: "brightness",
        target: "sound.cutoff",
        range: "0.2..0.9",
        curve: "exp",
        defaultValue: "0.5",
        line: 1,
      },
    ]);

    const params = instrument.params as SynthParams;

    expect(params.filter.cutoffHz).toBeGreaterThan(250);
    expect(params.filter.cutoffHz).toBeLessThan(6_000);

    const fallback = structuredClone(preset.instrument);

    SoundMacroMapper.apply(fallback, preset, [
      {
        track: "pad",
        name: "brightness",
        target: "sound.cutoff",
        range: null,
        curve: null,
        defaultValue: null,
        line: 1,
      },
    ]);

    const fallbackCutoff = (fallback.params as SynthParams).filter.cutoffHz;

    expect(fallbackCutoff).toBeGreaterThan(250);
    expect(fallbackCutoff).toBeLessThan(6_000);
  });

  it("applies drum macros to the kit pads", () => {
    const preset = SoundPresetCatalog.resolve("drum/kit-trap", "drums").preset;
    const instrument = structuredClone(preset.instrument);

    SoundMacroMapper.apply(instrument, preset, [
      {
        track: "drums",
        name: "kickDecay",
        target: "drum.kickDecay",
        range: "0..1",
        curve: null,
        defaultValue: "0.8",
        line: 1,
      },
    ]);

    const params = instrument.params as { kick: { decayS: number } };

    expect(params.kick.decayS).toBeCloseTo(0.4 + 0.8 * 1.6);
  });
});
