import type { ContentPackInstrument } from "@/Application/Ports/Interfaces/ContentPort";

import { SFX_LIBRARY_PACK_BY_CATEGORY, SFX_LIBRARY_PREFIX } from "../Config/SfxLibraryConfig";

export class InstalledSoundId
{
  private static readonly PATTERN = /^sf[z2]\/(.+)$/u;
  private static readonly LIBRARY_PATTERN = /^sfx\/lib\/([a-z]+)\/([a-z0-9-]+)$/u;

  static of(instrument: ContentPackInstrument): string
  {
    const category = instrument.category;

    if (category !== undefined) {
      const slug = instrument.id.split("/")[1] ?? "";

      return `${SFX_LIBRARY_PREFIX}${category}/${slug.slice(category.length + 1)}`;
    }

    return `${instrument.bank === undefined ? "sfz" : "sf2"}/${instrument.id}`;
  }

  static instrumentId(sound: string): string | null
  {
    const trimmed = sound.trim();
    const library = InstalledSoundId.LIBRARY_PATTERN.exec(trimmed);

    if (library !== null) {
      const [, category = "", name = ""] = library;
      const pack = SFX_LIBRARY_PACK_BY_CATEGORY[category];

      return pack === undefined ? null : `${pack}/${category}-${name}`;
    }

    return InstalledSoundId.PATTERN.exec(trimmed)?.[1] ?? null;
  }

  static packId(sound: string): string | null
  {
    return InstalledSoundId.instrumentId(sound)?.split("/")[0] ?? null;
  }
}
