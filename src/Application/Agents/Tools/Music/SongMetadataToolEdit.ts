import { ALBUM_LEVEL_CREDITS, SONG_LEVEL_CREDITS } from "@/Domain/Project/Config/SongMetadataConfig";
import type { ProjectFile } from "@/Domain/Project/Interfaces/ProjectFile";
import type { ProjectMetadata } from "@/Domain/Project/Interfaces/ProjectMetadata";
import type { ProjectSong } from "@/Domain/Project/Interfaces/ProjectSong";
import type { SongMetadata } from "@/Domain/Project/Interfaces/SongMetadata";
import { SongMetadataEdits } from "@/Domain/Project/Models/SongMetadataEdits";
import { SongMetadataError } from "@/Domain/Project/Models/SongMetadataError";
import { WorkspaceFiles } from "@/Domain/Project/Models/WorkspaceFiles";
import type { SongCreditField } from "@/Domain/Project/Types/SongCreditField";

import { ALBUM_FIELDS, SONG_FIELDS } from "../../Config/SongToolConfig";
import type { MusicToolSongs } from "../../Models/MusicToolSongs";
import type { NoDawToolOutcome } from "../../Types/NoDawToolOutcome";

export class SongMetadataToolEdit
{
  static readonly FIELDS = [...new Set<string>([...ALBUM_LEVEL_CREDITS, ...SONG_FIELDS, ...ALBUM_FIELDS])];

  static schema(field: string): Record<string, unknown>
  {
    if (field === "authorship") {
      return { type: "boolean" };
    }

    return field === "exclude" ? { type: "array", items: { type: "string" } } : { type: "string" };
  }

  static song(songs: MusicToolSongs, project: ProjectFile, song: ProjectSong, input: Readonly<Record<string, unknown>>): NoDawToolOutcome
  {
    const fields = SongMetadataToolEdit.typed(input);

    if (typeof fields === "string") {
      return { ok: false, error: fields };
    }

    const unknown = SongMetadataToolEdit.unknown(fields, [...SONG_LEVEL_CREDITS, ...SONG_FIELDS]);

    if (unknown !== null) {
      return { ok: false, error: `a song sets ${[...SONG_LEVEL_CREDITS, ...SONG_FIELDS].join(", ")}; ${unknown} belongs to the album (action album)` };
    }

    return SongMetadataToolEdit.applied(() => {
      const credits = { ...song.metadata.credits, ...SongMetadataToolEdit.credits(fields, SONG_LEVEL_CREDITS) };

      const next: SongMetadata = {
        credits,
        genre: SongMetadataToolEdit.text(fields, "genre", song.metadata.genre),
        year: SongMetadataToolEdit.text(fields, "year", song.metadata.year),
        isrc: SongMetadataToolEdit.text(fields, "isrc", song.metadata.isrc),
        comment: SongMetadataToolEdit.text(fields, "comment", song.metadata.comment),
        lyrics: SongMetadataToolEdit.text(fields, "lyrics", song.metadata.lyrics),
        cover: SongMetadataToolEdit.cover(project, fields, song.metadata.cover),
        excluded: SongMetadataToolEdit.excluded(fields, song.metadata.excluded, [...SONG_LEVEL_CREDITS, "cover"]),
      };

      songs.commit(SongMetadataEdits.song(project, song.id, next, new Date().toISOString()), `song metadata ${song.id}`);

      return `Saved the metadata of song ${song.id} "${song.name}" (${Object.keys(fields).join(", ")}).`;
    });
  }

  static album(songs: MusicToolSongs, project: ProjectFile, input: Readonly<Record<string, unknown>>): NoDawToolOutcome
  {
    const fields = SongMetadataToolEdit.typed(input);

    if (typeof fields === "string") {
      return { ok: false, error: fields };
    }

    const unknown = SongMetadataToolEdit.unknown(fields, [...ALBUM_LEVEL_CREDITS, ...ALBUM_FIELDS]);

    if (unknown !== null) {
      return { ok: false, error: `the album sets ${[...ALBUM_LEVEL_CREDITS, ...ALBUM_FIELDS].join(", ")}; ${unknown} belongs to a song (action metadata)` };
    }

    return SongMetadataToolEdit.applied(() => {
      const current = project.metadata;

      const next: ProjectMetadata = {
        authorship: typeof fields["authorship"] === "boolean" ? fields["authorship"] : current.authorship,
        credits: { ...current.credits, ...SongMetadataToolEdit.credits(fields, ALBUM_LEVEL_CREDITS) },
        album: SongMetadataToolEdit.text(fields, "album", current.album),
        genre: SongMetadataToolEdit.text(fields, "genre", current.genre),
        year: SongMetadataToolEdit.text(fields, "year", current.year),
        cover: SongMetadataToolEdit.cover(project, fields, current.cover),
        excluded: SongMetadataToolEdit.excluded(fields, current.excluded, ALBUM_LEVEL_CREDITS),
      };

      songs.commit(SongMetadataEdits.project(project, next, new Date().toISOString()), "album metadata");

      return `Saved the album metadata (${Object.keys(fields).join(", ")}).`;
    });
  }

  static describe(project: ProjectFile, metadata: SongMetadata | ProjectMetadata): Readonly<Record<string, unknown>> | null
  {
    const entries = Object.entries({ ...metadata.credits, ...metadata })
      .filter(([key, value]) => key !== "credits" && value !== null && value !== true && !(Array.isArray(value) && value.length === 0))
      .map(([key, value]): readonly [string, unknown] => {
        if (key === "cover" && typeof value === "string") {
          return [key, project.files.find((file) => file.id === value)?.name ?? value];
        }

        return key === "lyrics" && typeof value === "string" ? [key, `${value.split("\n").length} lines`] : [key, value];
      });

    return entries.length === 0 ? null : Object.fromEntries(entries);
  }

  private static excluded<Name extends string>(fields: Readonly<Record<string, unknown>>, current: readonly Name[], allowed: readonly Name[]): Name[]
  {
    const requested = fields["exclude"];
    const named = Array.isArray(requested) ? requested.map(String) : [];
    const unknown = named.find((name) => !(allowed as readonly string[]).includes(name));

    if (requested !== undefined && !Array.isArray(requested)) {
      throw new SongMetadataError("exclude is a list of field names to leave out");
    }

    if (unknown !== undefined) {
      throw new SongMetadataError(`\`${unknown}\` cannot be left out here; exclude takes ${allowed.join(", ")}`);
    }

    const kept = current.filter((name) => !(name in fields));

    return allowed.filter((name) => kept.includes(name) || named.includes(name));
  }

  private static typed(input: Readonly<Record<string, unknown>>): Readonly<Record<string, unknown>> | string
  {
    const fields: Record<string, unknown> = {};

    for (const [key, value] of Object.entries(input)) {
      if (key === "authorship") {
        if (typeof value !== "boolean") {
          return "authorship is true (credit the songs) or false (no credits in the files)";
        }
      } else if (key === "exclude") {
        if (!Array.isArray(value) || value.some((name) => typeof name !== "string")) {
          return 'exclude is a list of field names, e.g. ["lyricist", "cover"]';
        }
      } else if (key === "year" && typeof value === "number" && Number.isInteger(value)) {
        fields[key] = String(value);
        continue;
      } else if (typeof value !== "string") {
        return `${key} is text (an empty text clears it), not ${Array.isArray(value) ? "a list" : typeof value}; nothing was saved`;
      }

      fields[key] = value;
    }

    return fields;
  }

  private static applied(edit: () => string): NoDawToolOutcome
  {
    try {
      return { ok: true, summary: edit() };
    } catch (error) {
      if (error instanceof SongMetadataError) {
        return { ok: false, error: error.message };
      }

      throw error;
    }
  }

  private static unknown(fields: Readonly<Record<string, unknown>>, allowed: readonly string[]): string | null
  {
    return Object.keys(fields).find((key) => !allowed.includes(key)) ?? null;
  }

  private static credits(fields: Readonly<Record<string, unknown>>, allowed: readonly SongCreditField[]): Partial<Record<SongCreditField, string>>
  {
    return Object.fromEntries(allowed.flatMap((field) => (typeof fields[field] === "string" ? [[field, fields[field]]] : [])));
  }

  private static text(fields: Readonly<Record<string, unknown>>, key: string, current: string | null): string | null
  {
    const value = fields[key];

    return typeof value === "string" ? value : current;
  }

  private static cover(project: ProjectFile, fields: Readonly<Record<string, unknown>>, current: string | null): string | null
  {
    const value = fields["cover"];

    if (typeof value !== "string") {
      return current;
    }

    if (value.trim() === "") {
      return null;
    }

    const file = WorkspaceFiles.resolve(project, value);

    if (file === undefined) {
      throw new SongMetadataError(`No project file \`${value}\`; a cover is one of the project's pictures (add one with add_project_file).`);
    }

    return file.id;
  }
}
