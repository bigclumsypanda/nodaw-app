import { SONG_DEFAULT_NAME, SONG_ID_PREFIX } from "../Config/ProjectSongConfig";
import type { ProjectFile } from "../Interfaces/ProjectFile";
import type { ProjectSong } from "../Interfaces/ProjectSong";

export class ProjectSongs
{
  static find(project: ProjectFile, id: string): ProjectSong | undefined
  {
    return project.songs.find((song) => song.id === id);
  }

  static resolve(project: ProjectFile, reference: string): ProjectSong | undefined
  {
    const name = ProjectSongs.nameKey(reference);

    return ProjectSongs.find(project, reference.trim()) ?? project.songs.find((song) => ProjectSongs.nameKey(song.name) === name);
  }

  static latest(project: ProjectFile): ProjectSong
  {
    const [first, ...rest] = project.songs;

    if (first === undefined) {
      throw new Error("a project always holds a song");
    }

    let latest = first;

    for (const song of rest) {
      if (ProjectSongs.time(song.updatedAt) > ProjectSongs.time(latest.updatedAt)) {
        latest = song;
      }
    }

    return latest;
  }

  static nextId(project: ProjectFile): string
  {
    let highest = 0;

    for (const song of project.songs) {
      const number = song.id.startsWith(SONG_ID_PREFIX) ? Number(song.id.slice(SONG_ID_PREFIX.length)) : Number.NaN;

      if (Number.isInteger(number)) {
        highest = Math.max(highest, number);
      }
    }

    return `${SONG_ID_PREFIX}${highest + 1}`;
  }

  static defaultName(project: ProjectFile): string
  {
    let number = project.songs.length + 1;

    while (ProjectSongs.isTaken(project, `${SONG_DEFAULT_NAME} ${number}`)) {
      number += 1;
    }

    return `${SONG_DEFAULT_NAME} ${number}`;
  }

  static uniqueName(project: ProjectFile, base: string): string
  {
    let name = base;
    let number = 2;

    while (ProjectSongs.isTaken(project, name)) {
      name = `${base} ${number}`;
      number += 1;
    }

    return name;
  }

  static isTaken(project: ProjectFile, name: string, except: string | null = null): boolean
  {
    const key = ProjectSongs.nameKey(name);

    return project.songs.some((song) => song.id !== except && ProjectSongs.nameKey(song.name) === key);
  }

  private static nameKey(name: string): string
  {
    return name.trim().toLowerCase();
  }

  private static time(stamp: string): number
  {
    const time = Date.parse(stamp);

    return Number.isNaN(time) ? Number.NEGATIVE_INFINITY : time;
  }
}
