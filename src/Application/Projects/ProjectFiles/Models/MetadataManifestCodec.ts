import { DocumentStoreError } from "@/Application/Errors/DocumentStoreError";
import { EMPTY_PROJECT_METADATA, EMPTY_SONG_METADATA } from "@/Domain/Project/Config/EmptyMetadataConfig";
import { SONG_CREDIT_FIELDS, SONG_EXCLUSIONS } from "@/Domain/Project/Config/SongMetadataConfig";
import type { ProjectMetadata } from "@/Domain/Project/Interfaces/ProjectMetadata";
import type { SongMetadata } from "@/Domain/Project/Interfaces/SongMetadata";
import type { WorkspaceFile } from "@/Domain/Project/Interfaces/WorkspaceFile";
import { SongMetadataError } from "@/Domain/Project/Models/SongMetadataError";
import { SongMetadataRules } from "@/Domain/Project/Models/SongMetadataRules";
import type { SongCredits } from "@/Domain/Project/Types/SongCredits";

import { PROJECT_METADATA_FIELDS, SONG_METADATA_FIELDS } from "../Config/ProjectManifestConfig";
import { ProjectFieldReader } from "./ProjectFieldReader";

export class MetadataManifestCodec
{
  static encodeProject(metadata: ProjectMetadata): Record<string, unknown> | null
  {
    return MetadataManifestCodec.present({
      ...(metadata.authorship ? {} : { authorship: "off" }),
      credits: MetadataManifestCodec.encodeCredits(metadata.credits),
      album: metadata.album,
      genre: metadata.genre,
      year: metadata.year,
      cover: metadata.cover,
      excluded: metadata.excluded.length === 0 ? null : metadata.excluded,
    });
  }

  static encodeSong(metadata: SongMetadata): Record<string, unknown> | null
  {
    return MetadataManifestCodec.present({
      credits: MetadataManifestCodec.encodeCredits(metadata.credits),
      genre: metadata.genre,
      year: metadata.year,
      isrc: metadata.isrc,
      comment: metadata.comment,
      lyrics: metadata.lyrics,
      cover: metadata.cover,
      excluded: metadata.excluded.length === 0 ? null : metadata.excluded,
    });
  }

  static decodeProject(value: unknown, files: readonly WorkspaceFile[]): ProjectMetadata
  {
    if (value === undefined) {
      return EMPTY_PROJECT_METADATA;
    }

    const fields = ProjectFieldReader.object(value, PROJECT_METADATA_FIELDS);
    const authorship = fields["authorship"];

    if (authorship !== undefined && authorship !== "off") {
      throw new DocumentStoreError("schema_error", "invalid project authorship");
    }

    return MetadataManifestCodec.checked(() =>
      SongMetadataRules.project(files, {
        authorship: authorship === undefined,
        credits: MetadataManifestCodec.decodeCredits(fields["credits"]),
        album: MetadataManifestCodec.optional(fields["album"]),
        genre: MetadataManifestCodec.optional(fields["genre"]),
        year: MetadataManifestCodec.optional(fields["year"]),
        cover: MetadataManifestCodec.optional(fields["cover"]),
        excluded: MetadataManifestCodec.excluded(fields["excluded"], SONG_CREDIT_FIELDS),
      })
    );
  }

  static decodeSong(value: unknown, files: readonly WorkspaceFile[]): SongMetadata
  {
    if (value === undefined) {
      return EMPTY_SONG_METADATA;
    }

    const fields = ProjectFieldReader.object(value, SONG_METADATA_FIELDS);

    return MetadataManifestCodec.checked(() =>
      SongMetadataRules.song(files, {
        credits: MetadataManifestCodec.decodeCredits(fields["credits"]),
        genre: MetadataManifestCodec.optional(fields["genre"]),
        year: MetadataManifestCodec.optional(fields["year"]),
        isrc: MetadataManifestCodec.optional(fields["isrc"]),
        comment: MetadataManifestCodec.optional(fields["comment"]),
        lyrics: MetadataManifestCodec.optional(fields["lyrics"]),
        cover: MetadataManifestCodec.optional(fields["cover"]),
        excluded: MetadataManifestCodec.excluded(fields["excluded"], SONG_EXCLUSIONS),
      })
    );
  }

  private static encodeCredits(credits: SongCredits): Record<string, string> | null
  {
    const entries = SONG_CREDIT_FIELDS.flatMap((field) => (credits[field] === undefined ? [] : [[field, credits[field]] as const]));

    return entries.length === 0 ? null : Object.fromEntries(entries);
  }

  private static decodeCredits(value: unknown): SongCredits
  {
    if (value === undefined) {
      return {};
    }

    const fields = ProjectFieldReader.object(value, SONG_CREDIT_FIELDS);

    return Object.fromEntries(Object.entries(fields).map(([field, text]) => [field, ProjectFieldReader.text(text)]));
  }

  private static excluded<Name extends string>(value: unknown, known: readonly Name[]): Name[]
  {
    if (value === undefined) {
      return [];
    }

    const names = ProjectFieldReader.array(value, known.length).map((entry) => ProjectFieldReader.text(entry, 32));

    if (names.some((name) => !(known as readonly string[]).includes(name)) || new Set(names).size !== names.length) {
      throw new DocumentStoreError("schema_error", "invalid metadata exclusions");
    }

    return names as Name[];
  }

  private static optional(value: unknown): string | null
  {
    return value === undefined ? null : ProjectFieldReader.text(value);
  }

  private static present(fields: Record<string, unknown>): Record<string, unknown> | null
  {
    const set = Object.entries(fields).filter(([, value]) => value !== null && value !== undefined);

    return set.length === 0 ? null : Object.fromEntries(set);
  }

  private static checked<T>(read: () => T): T
  {
    try {
      return read();
    } catch (error) {
      if (error instanceof SongMetadataError) {
        throw new DocumentStoreError("schema_error", error.message);
      }

      throw error;
    }
  }
}
