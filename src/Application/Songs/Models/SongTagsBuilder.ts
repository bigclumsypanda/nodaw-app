import type { AuthorshipPreference } from "@/Application/Preferences/Interfaces/AuthorshipPreference";
import type { ProjectFile } from "@/Domain/Project/Interfaces/ProjectFile";
import type { ProjectSong } from "@/Domain/Project/Interfaces/ProjectSong";
import type { SongTagValues } from "@/Domain/Project/Interfaces/SongTagValues";
import { SongTagResolver } from "@/Domain/Project/Models/SongTagResolver";

import { ScoreParseMemo } from "./ScoreParseMemo";

export class SongTagsBuilder
{
  private readonly authorship: () => Promise<AuthorshipPreference>;

  constructor(authorship: () => Promise<AuthorshipPreference>)
  {
    this.authorship = authorship;
  }

  async build(project: ProjectFile, song: ProjectSong, title?: string): Promise<SongTagValues>
  {
    const authorship = await this.authorship();

    return SongTagsBuilder.resolve(project, song, authorship, title);
  }

  static resolve(project: ProjectFile, song: ProjectSong, authorship: AuthorshipPreference, title?: string): SongTagValues
  {
    const header = ScoreParseMemo.parse(song.score).header;

    return SongTagResolver.resolve({
      project,
      song,
      authorship: authorship.credits,
      header,
      year: String(new Date().getFullYear()),
      ...(title === undefined ? {} : { title }),
    });
  }
}
