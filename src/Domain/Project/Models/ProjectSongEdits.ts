import { EMPTY_SONG_METADATA } from "../Config/EmptyMetadataConfig";
import { PROJECT_LIMITS } from "../Config/ProjectLimits";
import { SONG_COPY_SUFFIX } from "../Config/ProjectSongConfig";
import type { NewSongInput } from "../Interfaces/NewSongInput";
import type { ProjectFile } from "../Interfaces/ProjectFile";
import type { ProjectSong } from "../Interfaces/ProjectSong";
import type { ProjectSongChange } from "../Interfaces/ProjectSongChange";
import type { SongMetadata } from "../Interfaces/SongMetadata";
import type { ProjectFrozenStem } from "../Types/ProjectFrozenStem";
import { ProjectSongError } from "./ProjectSongError";
import { ProjectSongs } from "./ProjectSongs";

export class ProjectSongEdits
{
  static create(project: ProjectFile, input: NewSongInput): ProjectSongChange
  {
    ProjectSongEdits.assertRoom(project);

    const song: ProjectSong = {
      id: ProjectSongs.nextId(project),
      name: ProjectSongEdits.freeName(project, input.name ?? ProjectSongs.defaultName(project), null),
      createdAt: input.now,
      updatedAt: input.now,
      score: input.score ?? "",
      frozen: [],
      metadata: EMPTY_SONG_METADATA,
    };

    return { project: { ...project, songs: [...project.songs, song], updatedAt: input.now }, song };
  }

  static duplicate(project: ProjectFile, id: string, input: NewSongInput): ProjectSongChange
  {
    const source = ProjectSongEdits.require(project, id);

    ProjectSongEdits.assertRoom(project);

    const name = input.name ?? ProjectSongs.uniqueName(project, `${source.name} ${SONG_COPY_SUFFIX}`);

    const song: ProjectSong = {
      id: ProjectSongs.nextId(project),
      name: ProjectSongEdits.freeName(project, name, null),
      createdAt: input.now,
      updatedAt: input.now,
      score: input.score ?? source.score,
      frozen: source.frozen,
      metadata: { ...source.metadata, isrc: null },
    };

    const index = project.songs.indexOf(source);
    const songs = [...project.songs.slice(0, index + 1), song, ...project.songs.slice(index + 1)];

    return { project: { ...project, songs, updatedAt: input.now }, song };
  }

  static rename(project: ProjectFile, id: string, name: string, now: string): ProjectFile
  {
    const song = ProjectSongEdits.require(project, id);
    const next = ProjectSongEdits.freeName(project, name, id);

    if (next === song.name) {
      return project;
    }

    return ProjectSongEdits.replace(project, { ...song, name: next, updatedAt: now }, now);
  }

  static remove(project: ProjectFile, id: string, now: string): ProjectFile
  {
    const song = ProjectSongEdits.require(project, id);

    if (project.songs.length === 1) {
      throw new ProjectSongError(`\`${song.name}\` is the project's only song; a project keeps at least one.`);
    }

    return { ...project, songs: project.songs.filter((candidate) => candidate !== song), updatedAt: now };
  }

  static move(project: ProjectFile, from: number, to: number): ProjectFile
  {
    const song = project.songs[from];
    const inRange = to >= 0 && to < project.songs.length;

    if (song === undefined || !inRange || from === to) {
      return project;
    }

    const songs = project.songs.filter((_, index) => index !== from);

    songs.splice(to, 0, song);

    return { ...project, songs };
  }

  static withScore(project: ProjectFile, id: string, score: string, now: string): ProjectFile
  {
    const song = ProjectSongEdits.require(project, id);

    return ProjectSongEdits.replace(project, { ...song, score, updatedAt: now }, now);
  }

  static withMetadata(project: ProjectFile, id: string, metadata: SongMetadata, now: string): ProjectFile
  {
    const song = ProjectSongEdits.require(project, id);

    return ProjectSongEdits.replace(project, { ...song, metadata, updatedAt: now }, now);
  }

  static withFrozen(project: ProjectFile, id: string, frozen: readonly ProjectFrozenStem[], now: string): ProjectFile
  {
    const song = ProjectSongEdits.require(project, id);

    return ProjectSongEdits.replace(project, { ...song, frozen, updatedAt: now }, now);
  }

  private static replace(project: ProjectFile, next: ProjectSong, now: string): ProjectFile
  {
    return { ...project, songs: project.songs.map((song) => (song.id === next.id ? next : song)), updatedAt: now };
  }

  private static require(project: ProjectFile, id: string): ProjectSong
  {
    const song = ProjectSongs.find(project, id);

    if (song === undefined) {
      throw new ProjectSongError(`No song \`${id}\`; the songs are ${project.songs.map((candidate) => `${candidate.id} "${candidate.name}"`).join(", ")}.`);
    }

    return song;
  }

  private static assertRoom(project: ProjectFile): void
  {
    if (project.songs.length >= PROJECT_LIMITS.maxSongs) {
      throw new ProjectSongError(`A project holds at most ${PROJECT_LIMITS.maxSongs} songs.`);
    }
  }

  private static freeName(project: ProjectFile, name: string, except: string | null): string
  {
    const trimmed = name.trim();
    const hasControl = [...trimmed].some((character) => (character.codePointAt(0) ?? 0) < 0x20 || character.codePointAt(0) === 0x7f);

    if (trimmed.length === 0 || trimmed.length > PROJECT_LIMITS.maxSongNameLength || hasControl) {
      throw new ProjectSongError(`A song name is 1 to ${PROJECT_LIMITS.maxSongNameLength} characters on one line.`);
    }

    if (ProjectSongs.isTaken(project, trimmed, except)) {
      throw new ProjectSongError(`Another song is already named "${trimmed}".`);
    }

    return trimmed;
  }
}
