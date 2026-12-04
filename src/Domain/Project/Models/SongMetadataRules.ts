import { COVER_MEDIA_TYPES, ISRC_PATTERN, SONG_CREDIT_FIELDS, SONG_EXCLUSIONS, SONG_METADATA_LIMITS, YEAR_PATTERN } from "../Config/SongMetadataConfig";
import type { ProjectMetadata } from "../Interfaces/ProjectMetadata";
import type { SongMetadata } from "../Interfaces/SongMetadata";
import type { WorkspaceFile } from "../Interfaces/WorkspaceFile";
import type { SongCreditField } from "../Types/SongCreditField";
import type { SongCredits } from "../Types/SongCredits";
import { SongMetadataError } from "./SongMetadataError";

export class SongMetadataRules
{
  static song(files: readonly WorkspaceFile[], metadata: SongMetadata): SongMetadata
  {
    const isrc = SongMetadataRules.line("ISRC", metadata.isrc)?.toUpperCase() ?? null;

    if (isrc !== null && !ISRC_PATTERN.test(isrc)) {
      throw new SongMetadataError(`"${isrc}" is not an ISRC; it reads CC-XXX-YY-NNNNN (country, registrant, year, number).`);
    }

    const credits = SongMetadataRules.credits(metadata.credits);
    const cover = SongMetadataRules.cover(files, metadata.cover);

    return {
      credits,
      genre: SongMetadataRules.line("genre", metadata.genre),
      year: SongMetadataRules.year(metadata.year),
      isrc,
      comment: SongMetadataRules.text("comment", metadata.comment, SONG_METADATA_LIMITS.commentChars),
      lyrics: SongMetadataRules.text("lyrics", metadata.lyrics, SONG_METADATA_LIMITS.lyricsChars),
      cover,
      excluded: SONG_EXCLUSIONS.filter((field) => metadata.excluded.includes(field) && (field === "cover" ? cover === null : credits[field] === undefined)),
    };
  }

  static project(files: readonly WorkspaceFile[], metadata: ProjectMetadata): ProjectMetadata
  {
    const credits = SongMetadataRules.credits(metadata.credits);

    return {
      authorship: metadata.authorship,
      credits,
      excluded: SONG_CREDIT_FIELDS.filter((field) => metadata.excluded.includes(field) && credits[field] === undefined),
      album: SongMetadataRules.line("album", metadata.album),
      genre: SongMetadataRules.line("genre", metadata.genre),
      year: SongMetadataRules.year(metadata.year),
      cover: SongMetadataRules.cover(files, metadata.cover),
    };
  }

  static credits(credits: SongCredits): SongCredits
  {
    const kept: Partial<Record<SongCreditField, string>> = {};

    for (const field of SONG_CREDIT_FIELDS) {
      const value = SongMetadataRules.line(field, credits[field]);

      if (value !== null) {
        kept[field] = value;
      }
    }

    return kept;
  }

  static isCover(files: readonly WorkspaceFile[], id: string): boolean
  {
    return files.some((file) => file.id === id && COVER_MEDIA_TYPES.includes(file.mediaType));
  }

  private static cover(files: readonly WorkspaceFile[], id: string | null): string | null
  {
    if (id === null) {
      return null;
    }

    if (!SongMetadataRules.isCover(files, id)) {
      throw new SongMetadataError(`\`${id}\` is not a PNG, JPEG or WebP picture among the project's files.`);
    }

    return id;
  }

  private static year(value: string | null): string | null
  {
    const year = SongMetadataRules.line("year", value);

    if (year !== null && !YEAR_PATTERN.test(year)) {
      throw new SongMetadataError(`"${year}" is not a year; write four digits, e.g. 2026.`);
    }

    return year;
  }

  private static line(name: string, value: string | null | undefined): string | null
  {
    const text = value?.trim() ?? "";

    if (text.length === 0) {
      return null;
    }

    if ([...text].length > SONG_METADATA_LIMITS.lineChars || SongMetadataRules.hasControl(text, false)) {
      throw new SongMetadataError(`The ${name} is one line of at most ${SONG_METADATA_LIMITS.lineChars} characters.`);
    }

    return text;
  }

  private static text(name: string, value: string | null, limit: number): string | null
  {
    const text = value?.replace(/\r\n?/g, "\n").trim() ?? "";

    if (text.length === 0) {
      return null;
    }

    if ([...text].length > limit || SongMetadataRules.hasControl(text, true)) {
      throw new SongMetadataError(`The ${name} holds at most ${limit} characters of text.`);
    }

    return text;
  }

  private static hasControl(text: string, multiline: boolean): boolean
  {
    for (const character of text) {
      const code = character.codePointAt(0) ?? 0;
      const allowed = multiline && (character === "\n" || character === "\t");

      if ((code < 0x20 || (code >= 0x7f && code < 0xa0)) && !allowed) {
        return true;
      }
    }

    return false;
  }
}
