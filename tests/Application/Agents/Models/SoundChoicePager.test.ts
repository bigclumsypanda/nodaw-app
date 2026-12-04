import { describe, expect, it } from "vitest";

import type { RankedSoundCandidate } from "@/Application/Agents/Interfaces/RankedSoundCandidate";
import { SoundChoicePager } from "@/Application/Agents/Models/SoundChoicePager";
import type { SoundQualityTier } from "@/Application/Audio/Interfaces/SoundQualityTier";

function library(id: string, tier: SoundQualityTier): RankedSoundCandidate
{
  const entry = { id, source: "sampled" as const, tier, pack: null, roles: ["pad"], tags: [], description: id, macros: [] };

  return { id, roles: ["pad"], tags: [], description: id, tier, entry };
}

function plugin(id: string, tier: SoundQualityTier, character: readonly string[] = []): RankedSoundCandidate
{
  const entry = {
    id,
    source: "plugin" as const,
    tier: "plugin" as const,
    plugin: "Surge XT",
    kind: "instrument" as const,
    role: "pad",
    category: "Pads",
    tags: [],
    description: null,
    character,
    macros: [],
    macrosChecked: false as const,
  };

  return { id, roles: ["pad"], tags: [], description: id, tier, entry };
}

function ids(candidates: readonly RankedSoundCandidate[]): string[]
{
  return candidates.map((candidate) => candidate.id);
}

describe("find_sounds pages", () => {
  const recordings = Array.from({ length: 20 }, (_, index) => library(`sfz/strings/take${String.fromCharCode(97 + index)}`, "recording"));
  const synths = Array.from({ length: 5 }, (_, index) => library(`synth/pad${String.fromCharCode(97 + index)}`, "synth"));

  it("keeps places for the other groups instead of filling the page with one, in quality order", () => {
    const page = SoundChoicePager.page([...recordings, ...synths], { limit: 8, page: 1, diverse: true });

    expect(ids(page.candidates)).toEqual([...ids(recordings.slice(0, 6)), "synth/pada", "synth/padb"]);
    expect(page).toMatchObject({ total: 25, pages: 4, folded: 0 });
    expect([...page.tiers]).toEqual([["recording", 20], ["synth", 5]]);
    expect(ids(SoundChoicePager.page([...recordings, ...synths], { limit: 8, page: 1, diverse: false }).candidates)).toEqual(ids(recordings.slice(0, 8)));
  });

  it("continues on the next page with what the earlier pages left, without repeats", () => {
    const all = [...recordings, ...synths];
    const pages = [1, 2, 3, 4, 5].map((page) => ids(SoundChoicePager.page(all, { limit: 8, page, diverse: true }).candidates));

    expect(new Set(pages.flat()).size).toBe(25);
    expect(pages[3]).toHaveLength(1);
    expect(pages[4]).toEqual([]);
  });

  it("folds numbered variants of one plugin sound measured alike, never different ones, library sounds or the user's own", () => {
    const ranked = [
      plugin("plugin/surge-xt/pad-1", "plugin", ["wide"]),
      plugin("plugin/surge-xt/pad-2", "plugin", ["wide"]),
      plugin("plugin/surge-xt/pad-3", "plugin", ["bright"]),
      plugin("plugin/odin-2/pad-2", "plugin", ["wide"]),
      plugin("plugin/surge-xt/pad-ii", "prepared", ["wide"]),
      plugin("plugin/surge-xt/padding", "plugin", ["wide"]),
    ];

    const page = SoundChoicePager.page(ranked, { limit: 16, page: 1, diverse: true });

    expect(ids(page.candidates)).toEqual(["plugin/surge-xt/pad-1", "plugin/surge-xt/pad-3", "plugin/odin-2/pad-2", "plugin/surge-xt/pad-ii", "plugin/surge-xt/padding"]);
    expect(page.folded).toBe(1);

    const pianos = [library("sf2/gm/electric-piano-1", "gm"), library("sf2/gm/electric-piano-2", "gm")];

    expect(SoundChoicePager.page(pianos, { limit: 16, page: 1, diverse: true }).folded).toBe(0);
  });
});
