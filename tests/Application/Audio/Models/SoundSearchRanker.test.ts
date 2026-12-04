import { describe, expect, it } from "vitest";

import { SoundPresetCatalog } from "@/Application/Audio/Config/SoundPresets";
import type { SoundPreset } from "@/Application/Audio/Interfaces/SoundPreset";
import type { SoundQualityTier } from "@/Application/Audio/Interfaces/SoundQualityTier";
import { SoundQualityRanks } from "@/Application/Audio/Models/SoundQualityRanks";
import { SoundSearchRanker } from "@/Application/Audio/Models/SoundSearchRanker";

function preset(id: string, roles: string[], tags: string[], description: string, tier: number): SoundPreset & { readonly quality: SoundQualityTier }
{
  const quality: SoundQualityTier = (["recording", "modelled", "gm", "synth"] as const)[tier] ?? "synth";

  return { id, roles, tags, description, macros: {}, instrument: { kind: "synth", gainDb: 0, params: {} }, quality };
}

const SOUNDS = [
  preset("synth/organ", ["keys"], ["organ", "electronic"], "Synth organ", 3),
  preset("gm/church-organ", ["keys"], ["organ"], "Church organ", 2),
  preset("rings/organ-pipe", ["keys"], ["organ", "modelled"], "Modeled pipe organ", 1),
  preset("sfz/pipe-organ", ["keys"], ["organ", "sampled"], "Recorded pipe organ", 0),
  preset("sfz/fingered-bass", ["bass"], ["bass-guitar", "sampled"], "Fingered bass guitar, funk lines", 0),
  preset("sfz/clean-guitar", ["keys"], ["guitar", "sampled"], "Clean electric guitar", 0),
  preset("sfx/glass-click", ["fx"], ["glass", "ui"], "Glass click", 0),
  preset("synth/glass-pad", ["pad"], ["pad", "glass"], "Glassy pad", 3),
  preset("sfz/short-pluck", ["bass"], ["bass", "sampled"], "Short plucked bass with a click of the finger", 0),
  preset("sfx/lib/impact/heavy-1", ["fx"], ["impact", "sfx"], "Heavy impact", 0),
  preset("synth/boom", ["fx"], ["impact", "cinematic"], "Cinematic impact boom", 3),
  preset("sfz/cello", ["keys"], ["cello", "sampled"], "Cinematic solo cello", 0),
  preset("rings/hang-drum", ["keys"], ["handpan", "steel"], "Modeled handpan on a steel shell", 1),
  preset("sfz/rock-kit", ["drums"], ["kit", "drum", "sampled"], "Rock drum kit", 0),
];

const rank = (query: string): string[] => SoundSearchRanker.rank(query, SOUNDS, (sound, request) => SoundQualityRanks.rank(sound.quality, request)).map((sound) => sound.id);

describe("SoundSearchRanker", () => {
  it("orders an acoustic request recording, modeled, General MIDI, synth", () => {
    expect(rank("church organ")).toEqual(["sfz/pipe-organ", "rings/organ-pipe", "gm/church-organ", "synth/organ"]);
  });

  it("orders an electronic request synth first and General MIDI last", () => {
    expect(rank("analog organ")).toEqual(["synth/organ", "rings/organ-pipe", "sfz/pipe-organ", "gm/church-organ"]);
  });

  it("matches instruments by whole tags, prefers the named role and keeps one-shots aside", () => {
    expect(rank("funk guitar")[0]).toBe("sfz/clean-guitar");
    expect(rank("glass pad")).toEqual(["synth/glass-pad", "sfx/glass-click"]);
    expect(rank("glass click ui")[0]).toBe("sfx/glass-click");
  });

  it("puts the effects family first for an effect request", () => {
    expect(rank("short ui click").slice(0, 2)).toEqual(["sfx/glass-click", "sfz/short-pluck"]);
    expect(rank("cinematic impact")).toEqual(["synth/boom", "sfx/lib/impact/heavy-1", "sfz/cello"]);
  });

  it("reads a two-word instrument name as one instrument", () => {
    expect(rank("steel hang drum")[0]).toBe("rings/hang-drum");
    expect(rank("drum kit")[0]).toBe("sfz/rock-kit");
  });

  it("finds the obvious built-in sound for common requests", () => {
    const first = (query: string): string | undefined => SoundPresetCatalog.search(query)[0]?.id;

    expect(first("acid bass")).toBe("synth/acid-bass");
    expect(first("deep sub bass")).toBe("synth/sub-bass");
    expect(first("vinyl crackle")).toBe("fx/vinyl-crackle");
    expect(SoundPresetCatalog.search("glassy pad")[0]?.roles).toContain("pad");
    expect(SoundPresetCatalog.search("80s brass stab").slice(0, 3).every((sound) => sound.tags.includes("brass"))).toBe(true);
  });
});
