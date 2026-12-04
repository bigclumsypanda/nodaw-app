import { DocumentStoreError } from "@/Application/Errors/DocumentStoreError";
import { SCORE_LIMITS } from "@/Domain/Music/Score/Config/ScoreLimits";
import { PROJECT_LIMITS } from "@/Domain/Project/Config/ProjectLimits";
import { SONG_ID_PATTERN } from "@/Domain/Project/Config/ProjectSongConfig";
import type { ProjectSong } from "@/Domain/Project/Interfaces/ProjectSong";
import type { WorkspaceFile } from "@/Domain/Project/Interfaces/WorkspaceFile";

import { SONG_MANIFEST_FIELDS } from "../Config/ProjectManifestConfig";
import type { ProjectSongText } from "../Types/ProjectSongText";
import { MetadataManifestCodec } from "./MetadataManifestCodec";
import { PluginManifestCodec } from "./PluginManifestCodec";
import { ProjectFieldReader } from "./ProjectFieldReader";

export class SongManifestCodec
{
  static encode(songs: readonly ProjectSong[]): readonly Record<string, unknown>[]
  {
    return songs.map((song) => {
      const metadata = MetadataManifestCodec.encodeSong(song.metadata);

      return {
        id: song.id,
        name: song.name,
        createdAt: song.createdAt,
        updatedAt: song.updatedAt,
        ...(song.frozen.length === 0 ? {} : { frozen: song.frozen }),
        ...(metadata === null ? {} : { metadata }),
      };
    });
  }

  static decode(value: unknown, texts: readonly ProjectSongText[], files: readonly WorkspaceFile[]): ProjectSong[]
  {
    const entries = ProjectFieldReader.array(value, PROJECT_LIMITS.maxSongs);
    const scores = new Map(texts.map((text) => [text.id, text.score]));

    if (entries.length === 0 || scores.size !== texts.length || texts.length !== entries.length) {
      throw new DocumentStoreError("schema_error", "a project lists each of its songs once, with one score each");
    }

    const songs = entries.map((entry) => SongManifestCodec.song(entry, scores, files));
    const ids = new Set(songs.map((song) => song.id));
    const frozen = songs.reduce((sum, song) => sum + song.frozen.length, 0);

    if (ids.size !== songs.length || frozen > PROJECT_LIMITS.maxFrozenStems) {
      throw new DocumentStoreError("schema_error", "duplicate song ids or too many frozen stems");
    }

    return songs;
  }

  private static song(entry: unknown, scores: ReadonlyMap<string, string>, files: readonly WorkspaceFile[]): ProjectSong
  {
    const fields = ProjectFieldReader.object(entry, SONG_MANIFEST_FIELDS);
    const id = ProjectFieldReader.text(fields["id"], 32);
    const name = ProjectFieldReader.text(fields["name"], PROJECT_LIMITS.maxSongNameLength);
    const score = scores.get(id);
    const hasControl = [...name].some((character) => (character.codePointAt(0) ?? 0) < 0x20 || character.codePointAt(0) === 0x7f);

    if (!SONG_ID_PATTERN.test(id) || name.trim().length === 0 || hasControl) {
      throw new DocumentStoreError("schema_error", "invalid song id or name");
    }

    if (score === undefined || score.length > SCORE_LIMITS.maxInputChars) {
      throw new DocumentStoreError("schema_error", `song ${id} has no score or an oversized one`);
    }

    return {
      id,
      name,
      createdAt: ProjectFieldReader.text(fields["createdAt"], PROJECT_LIMITS.maxTimestampLength),
      updatedAt: ProjectFieldReader.text(fields["updatedAt"], PROJECT_LIMITS.maxTimestampLength),
      score,
      frozen: PluginManifestCodec.readFrozen(fields["frozen"]),
      metadata: MetadataManifestCodec.decodeSong(fields["metadata"], files),
    };
  }
}
