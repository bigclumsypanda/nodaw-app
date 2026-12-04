import { describe, expect, it } from "vitest";

import { SoundPresetCatalog } from "@/Application/Audio/Config/SoundPresets";
import { LibraryShelves } from "@/Application/Audio/Models/LibraryShelves";
import { SoundShelfSorter } from "@/Application/Audio/Models/SoundShelfSorter";

function preset(id: string)
{
  const found = SoundPresetCatalog.search("").find((candidate) => candidate.id === id);

  if (found === undefined) {
    throw new Error(`missing preset ${id}`);
  }

  return found;
}

describe("SoundShelfSorter", () => {
  it("shelves sounds by kind of instrument, kits and one-shots first, synths last", () => {
    const places = ["drum/kit-trap", "sfx/coin", "synth/e-piano", "fm/vibes", "fm/brass-horn", "synth/sub-bass", "synth/warm-pad", "synth/saw-lead", "rings/harp"].map((
      id,
    ) => [id, SoundShelfSorter.path(preset(id))]);

    expect(places).toEqual([
      ["drum/kit-trap", "drums/electronic"],
      ["sfx/coin", "sfx/effects"],
      ["synth/e-piano", "keys/electric-pianos"],
      ["fm/vibes", "mallets/mallets"],
      ["fm/brass-horn", "brass/synth"],
      ["synth/sub-bass", "basses/synth"],
      ["synth/warm-pad", "synths/pads"],
      ["synth/saw-lead", "synths/leads"],
      ["rings/harp", "plucked/harps"],
    ]);
  });
});

describe("LibraryShelves", () => {
  const shelves = new LibraryShelves(SoundPresetCatalog.search(""));

  it("summarizes every top shelf with its inner shelves and sources", () => {
    const keys = shelves.summary().find((line) => line.startsWith("- keys ("));

    expect(keys).toMatch(/electric-pianos \d+/u);
    expect(keys).toMatch(/\d+ synth/u);
  });

  it("lists a shelf's inner shelves, then pages of its sounds", () => {
    const top = shelves.browse("synths", { offset: 0, limit: 30 });

    expect(top?.kind).toBe("shelves");
    expect(top?.kind === "shelves" ? top.shelves.map((shelf) => shelf.path) : []).toContain("synths/pads");

    const first = shelves.browse("synths/pads", { offset: 0, limit: 2 });
    const second = first?.kind === "sounds" && first.next !== null ? shelves.browse("synths/pads", { offset: first.next, limit: 2 }) : null;

    expect(first?.kind === "sounds" ? [first.sounds.length, first.total > 2] : []).toEqual([2, true]);
    expect(second?.kind === "sounds" ? second.offset : null).toBe(2);
    expect(shelves.browse("synths/none", { offset: 0, limit: 2 })).toBeNull();
    expect(shelves.browse("nowhere", { offset: 0, limit: 2 })).toBeNull();
  });
});
