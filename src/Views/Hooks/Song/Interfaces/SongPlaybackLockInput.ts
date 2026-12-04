import type { ProjectEditLock } from "@/Application/Projects/ProjectFiles/Models/ProjectEditLock";
import type { SongVariantPreview } from "@/Views/Models/Song/Types/SongSelection";

export interface SongPlaybackLockInput
{
  readonly lock: Pick<ProjectEditLock, "acquire">;
  readonly playing: boolean;
  readonly listening: boolean;
  readonly previewVariant: SongVariantPreview | null;
}
