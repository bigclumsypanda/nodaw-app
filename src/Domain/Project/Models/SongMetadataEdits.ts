import type { ProjectFile } from "../Interfaces/ProjectFile";
import type { ProjectMetadata } from "../Interfaces/ProjectMetadata";
import type { SongMetadata } from "../Interfaces/SongMetadata";
import { ProjectSongEdits } from "./ProjectSongEdits";
import { SongMetadataRules } from "./SongMetadataRules";

export class SongMetadataEdits
{
  static song(project: ProjectFile, id: string, metadata: SongMetadata, now: string): ProjectFile
  {
    const next = SongMetadataRules.song(project.files, metadata);
    const current = project.songs.find((song) => song.id === id)?.metadata;

    if (current !== undefined && SongMetadataEdits.same(current, next)) {
      return project;
    }

    return ProjectSongEdits.withMetadata(project, id, next, now);
  }

  static project(project: ProjectFile, metadata: ProjectMetadata, now: string): ProjectFile
  {
    const next = SongMetadataRules.project(project.files, metadata);

    if (SongMetadataEdits.same(project.metadata, next)) {
      return project;
    }

    return { ...project, metadata: next, updatedAt: now };
  }

  static forgetCover(project: ProjectFile, id: string): ProjectFile
  {
    const covers = project.metadata.cover === id || project.songs.some((song) => song.metadata.cover === id);

    if (!covers) {
      return project;
    }

    return {
      ...project,
      metadata: project.metadata.cover === id ? { ...project.metadata, cover: null } : project.metadata,
      songs: project.songs.map((song) => (song.metadata.cover === id ? { ...song, metadata: { ...song.metadata, cover: null } } : song)),
    };
  }

  private static same(left: object, right: object): boolean
  {
    return JSON.stringify(left) === JSON.stringify(right);
  }
}
