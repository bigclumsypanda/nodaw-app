import type { ProjectSong } from "@/Domain/Project/Interfaces/ProjectSong";

export interface SongNameDialogProps
{
  readonly song: ProjectSong | null;
  readonly onClose: () => void;
  readonly onRename: (id: string, name: string) => string | null;
}
