import { COPYRIGHT_PLACEHOLDERS, SONG_CREDIT_FIELDS } from "../Config/SongMetadataConfig";
import type { ProjectMetadata } from "../Interfaces/ProjectMetadata";
import type { SongCreditSource } from "../Interfaces/SongCreditSource";
import type { SongMetadata } from "../Interfaces/SongMetadata";
import type { SongCreditField } from "../Types/SongCreditField";
import type { SongCredits } from "../Types/SongCredits";

export class SongCreditResolver
{
  static resolve(project: ProjectMetadata, song: SongMetadata | null, app: SongCredits): Partial<Record<SongCreditField, SongCreditSource>>
  {
    if (!project.authorship) {
      return {};
    }

    const resolved: Partial<Record<SongCreditField, SongCreditSource>> = {};

    for (const field of SONG_CREDIT_FIELDS) {
      const source = SongCreditResolver.pick(field, project, song, app);

      if (source !== null) {
        resolved[field] = source;
      }
    }

    const albumArtistLeftOut = project.excluded.includes("albumArtist") || (song?.excluded.includes("albumArtist") ?? false);

    if (resolved.albumArtist === undefined && !albumArtistLeftOut) {
      const artist = SongCreditResolver.pick("artist", project, null, app);

      if (artist !== null) {
        resolved.albumArtist = artist;
      }
    }

    return resolved;
  }

  static copyright(template: string, year: string, artist: string | null): string | null
  {
    if (template.includes(COPYRIGHT_PLACEHOLDERS.artist) && artist === null) {
      return null;
    }

    const text = template.replaceAll(COPYRIGHT_PLACEHOLDERS.year, year).replaceAll(COPYRIGHT_PLACEHOLDERS.artist, artist ?? "").replace(/\s+/g, " ").trim();

    return text.length === 0 ? null : text;
  }

  private static pick(field: SongCreditField, project: ProjectMetadata, song: SongMetadata | null, app: SongCredits): SongCreditSource | null
  {
    const own = song?.credits[field];

    if (own !== undefined) {
      return { value: own, from: "song" };
    }

    if (song?.excluded.includes(field) === true) {
      return null;
    }

    const shared = project.credits[field];

    if (shared !== undefined) {
      return { value: shared, from: "project" };
    }

    if (project.excluded.includes(field)) {
      return null;
    }

    const global = app[field];

    return global === undefined || global.trim().length === 0 ? null : { value: global.trim(), from: "app" };
  }
}
