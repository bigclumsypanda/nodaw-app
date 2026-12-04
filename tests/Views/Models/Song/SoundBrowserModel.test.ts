import { describe, expect, it } from "vitest";

import { SoundPresetCatalog } from "@/Application/Audio/Config/SoundPresets";
import { ContentCatalog } from "@/Application/Content/Models/ContentCatalog";
import { SoundBrowserModel } from "@/Views/Models/Song/Models/SoundBrowserModel";
import { SoundControlKind } from "@/Views/Models/Song/Models/SoundControlKind";

describe("SoundBrowserModel", () => {
  it("offers the fitting sounds and everything first, then the shelves that hold sounds, the plugins last", () => {
    const library = SoundPresetCatalog.search("", ContentCatalog.EMPTY);
    const ids = SoundBrowserModel.categories(library, true).map((category) => category.id);

    expect(ids.slice(0, 2)).toEqual(["fits", "all"]);
    expect(ids.at(-1)).toBe("plugins");
    expect(ids).toContain("drums");
    expect(SoundBrowserModel.categories(library, false).map((category) => category.id)).not.toContain("plugins");
  });

  it("draws a library sound as its instrument and a plugin sound as its track's role", () => {
    expect(SoundBrowserModel.currentGlyph("drum/kit-trap", "drums", ContentCatalog.EMPTY)).toEqual({ instrument: "drum-machine" });
    expect(SoundBrowserModel.currentGlyph("plugin/tone/loud", "bass", ContentCatalog.EMPTY)).toEqual({ instrument: "electric-bass" });
  });
});

describe("SoundControlKind", () => {
  it("reads what a control does from its name, else from its target", () => {
    expect(SoundControlKind.of("Level", "sound.level").id).toBe("level");
    expect(SoundControlKind.of("Macro1", "mix.space").id).toBe("space");
    expect(SoundControlKind.of("Macro2", "sound.param:7").id).toBeNull();
  });
});
