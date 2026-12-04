import type { ProjectSong } from "@/Domain/Project/Interfaces/ProjectSong";
import { ProjectSongEdits } from "@/Domain/Project/Models/ProjectSongEdits";

import type { ProjectSongHost } from "../Interfaces/ProjectSongHost";

export class ProjectSongService
{
  private readonly host: ProjectSongHost;

  constructor(host: ProjectSongHost)
  {
    this.host = host;
  }

  create(name?: string, score?: string): ProjectSong
  {
    const change = ProjectSongEdits.create(this.host.get(), { ...(name === undefined ? {} : { name }), ...(score === undefined ? {} : { score }), now: ProjectSongService.now() });

    this.host.update(change.project, `new song ${change.song.name}`, "song");
    this.host.activateSong(change.song.id);

    return change.song;
  }

  duplicate(id: string, name?: string): ProjectSong
  {
    const change = ProjectSongEdits.duplicate(this.host.get(), id, { ...(name === undefined ? {} : { name }), now: ProjectSongService.now() });

    this.host.update(change.project, `duplicate song ${id}`, "song");
    this.host.activateSong(change.song.id);

    return change.song;
  }

  rename(id: string, name: string): void
  {
    const project = this.host.get();
    const next = ProjectSongEdits.rename(project, id, name, ProjectSongService.now());

    if (next !== project) {
      this.host.update(next, `rename song ${id}`, "song");
    }
  }

  remove(id: string): void
  {
    this.host.update(ProjectSongEdits.remove(this.host.get(), id, ProjectSongService.now()), `delete song ${id}`, "song");
  }

  move(from: number, to: number): void
  {
    const project = this.host.get();
    const next = ProjectSongEdits.move(project, from, to);

    if (next !== project) {
      this.host.update(next, "reorder songs", "song");
    }
  }

  private static now(): string
  {
    return new Date().toISOString();
  }
}
