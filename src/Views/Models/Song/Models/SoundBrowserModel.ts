import type { SoundPreset } from "@/Application/Audio/Interfaces/SoundPreset";
import type { SoundSwapOption } from "@/Application/Audio/Interfaces/SoundSwapOption";
import { SoundShelfSorter } from "@/Application/Audio/Models/SoundShelfSorter";
import { SoundSwapModel } from "@/Application/Audio/Models/SoundSwapModel";
import type { ContentLookup } from "@/Application/Content/Interfaces/ContentLookup";
import { TrackInstrument } from "@/Application/Instruments/Models/TrackInstrument";

import { SOUND_BROWSER_ALL, SOUND_BROWSER_FITS, SOUND_BROWSER_FIXED_GLYPHS, SOUND_BROWSER_PLUGINS, SOUND_SHELF_GLYPHS, SOUND_SHELF_ORDER, SOUND_UNKNOWN_GLYPH } from "../Config/SoundBrowserConfig";
import type { SoundBrowserCategory } from "../Types/SoundBrowserCategory";
import type { SoundBrowserRow } from "../Types/SoundBrowserRow";
import type { SoundGlyph } from "../Types/SoundGlyph";

export class SoundBrowserModel
{
  private static readonly shelves = new WeakMap<SoundPreset, string>();

  static shelfOf(preset: SoundPreset): string
  {
    const known = SoundBrowserModel.shelves.get(preset);

    if (known !== undefined) {
      return known;
    }

    const shelf = SoundShelfSorter.place(preset).shelf;

    SoundBrowserModel.shelves.set(preset, shelf);

    return shelf;
  }

  static glyphOf(preset: SoundPreset): SoundGlyph
  {
    return { instrument: TrackInstrument.ofPreset(preset) };
  }

  static currentGlyph(sound: string, role: string, content: ContentLookup): SoundGlyph
  {
    return { instrument: TrackInstrument.of({ sound, role }, content) };
  }

  static categories(presets: readonly SoundPreset[], plugins: boolean): readonly SoundBrowserCategory[]
  {
    const counts = new Map<string, number>();

    for (const preset of presets) {
      const shelf = SoundBrowserModel.shelfOf(preset);

      counts.set(shelf, (counts.get(shelf) ?? 0) + 1);
    }

    const shelves = SOUND_SHELF_ORDER.filter((shelf) => (counts.get(shelf) ?? 0) > 0).map((shelf) => ({
      id: shelf,
      glyph: SOUND_SHELF_GLYPHS[shelf] ?? SOUND_UNKNOWN_GLYPH,
      count: counts.get(shelf) ?? 0,
    }));

    return [
      { id: SOUND_BROWSER_FITS, glyph: SOUND_BROWSER_FIXED_GLYPHS[SOUND_BROWSER_FITS], count: null },
      { id: SOUND_BROWSER_ALL, glyph: SOUND_BROWSER_FIXED_GLYPHS[SOUND_BROWSER_ALL], count: presets.length },
      ...shelves,
      ...(plugins ? [{ id: SOUND_BROWSER_PLUGINS, glyph: SOUND_BROWSER_FIXED_GLYPHS[SOUND_BROWSER_PLUGINS], count: null }] : []),
    ];
  }

  static rows(presets: readonly SoundPreset[], content: ContentLookup, familyLabel: (family: string) => string): readonly SoundBrowserRow[]
  {
    return presets.map((preset) => SoundBrowserModel.row(SoundSwapModel.optionOf(preset, content), preset, familyLabel));
  }

  static row(option: SoundSwapOption, preset: SoundPreset | undefined, familyLabel: (family: string) => string): SoundBrowserRow
  {
    const glyph = preset === undefined ? SOUND_UNKNOWN_GLYPH : SoundBrowserModel.glyphOf(preset);
    const about = preset === undefined || preset.description === "" ? {} : { about: preset.description };

    return { id: option.id, name: option.name, origin: option.pack ?? familyLabel(option.family), source: option.source, glyph, ...about };
  }

  static voiceRow(voice: string, origin: string): SoundBrowserRow
  {
    const words = voice.replace(/^sfx\//u, "").replace(/-/gu, " ");

    return { id: voice, name: words.charAt(0).toUpperCase() + words.slice(1), origin, source: "synth", glyph: { kind: "synth-poly" } };
  }
}
