import type { ProjectSong } from "@/Domain/Project/Interfaces/ProjectSong";

export type MusicToolSongSnapshot = { readonly ok: true; readonly song: ProjectSong; readonly active: boolean; readonly score: string; readonly revision: string } | {
  readonly ok: false;
  readonly error: string;
};
