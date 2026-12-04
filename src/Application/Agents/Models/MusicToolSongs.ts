import type { ProjectSongService } from "@/Application/Projects/ProjectFiles/Models/ProjectSongService";
import type { SongTagsBuilder } from "@/Application/Songs/Models/SongTagsBuilder";
import type { ProjectFile } from "@/Domain/Project/Interfaces/ProjectFile";
import type { ProjectSong } from "@/Domain/Project/Interfaces/ProjectSong";
import type { SongTagValues } from "@/Domain/Project/Interfaces/SongTagValues";
import { ProjectSongs } from "@/Domain/Project/Models/ProjectSongs";
import { ScoreRevision } from "@/Domain/Transactions/Models/ScoreRevision";

import type { MusicToolSetDependencies } from "../Interfaces/MusicToolSetDependencies";
import type { MusicToolSongSnapshot } from "../Interfaces/MusicToolSongSnapshot";

export class MusicToolSongs
{
  private readonly projectFiles: MusicToolSetDependencies["projectFiles"];
  private readonly songTags: SongTagsBuilder | undefined;

  constructor(projectFiles: MusicToolSetDependencies["projectFiles"], songTags?: SongTagsBuilder)
  {
    this.projectFiles = projectFiles;
    this.songTags = songTags;
  }

  async activeTags(): Promise<SongTagValues>
  {
    const project = this.projectFiles.current();
    const song = this.projectFiles.currentSong();

    return project === null || song === null || this.songTags === undefined ? {} : this.songTags.build(project, song);
  }

  active(): ProjectSong | null
  {
    return this.projectFiles.currentSong();
  }

  service(): ProjectSongService
  {
    return this.projectFiles.songs;
  }

  commit(next: ProjectFile, summary: string): void
  {
    if (next !== this.projectFiles.get()) {
      this.projectFiles.update(next, summary, "song");
    }
  }

  activate(id: string): void
  {
    this.projectFiles.activateSong(id);
  }

  snapshot(reference: string | null): MusicToolSongSnapshot
  {
    const project = this.projectFiles.current();
    const active = this.projectFiles.currentSong();

    if (project === null || active === null) {
      return { ok: false, error: "No project is open." };
    }

    const song = reference === null ? active : ProjectSongs.resolve(project, reference);

    if (song === undefined) {
      return { ok: false, error: `No song \`${reference ?? ""}\`; the songs are ${MusicToolSongs.list(project, active.id)}.` };
    }

    return { ok: true, song, active: song.id === active.id, score: song.score, revision: ScoreRevision.of(song.score) };
  }

  where(): string
  {
    const song = this.projectFiles.currentSong();
    const several = (this.projectFiles.current()?.songs.length ?? 0) > 1;

    return song === null || !several ? "" : ` · in song ${song.id} "${song.name}"`;
  }

  otherSongNote(revision: string): string
  {
    const project = this.projectFiles.current();
    const active = this.projectFiles.currentSong();
    const owner = project?.songs.find((song) => song.id !== active?.id && ScoreRevision.of(song.score) === revision);

    if (owner === undefined || active === null) {
      return "";
    }

    return `Revision ${revision} is song ${owner.id} "${owner.name}", but the active song is ${active.id} "${active.name}"; use songs action=switch to edit ${owner.id}. `;
  }

  static list(project: ProjectFile, active: string | null = null): string
  {
    return project.songs.map((song) => `${song.id} "${song.name}"${song.id === active ? " (active)" : ""}`).join(", ");
  }
}
