import type { ProjectStamp } from "../Interfaces/ProjectStamp";
import type { ProjectFileService } from "./ProjectFileService";

export class ProjectStampGuard
{
  static stamp(files: ProjectFileService): ProjectStamp
  {
    return { projectId: files.get().id, songId: files.activeSong().id, epoch: files.assets.epoch };
  }

  static isCurrent(files: ProjectFileService, stamp: ProjectStamp): boolean
  {
    return files.current()?.id === stamp.projectId && files.currentSong()?.id === stamp.songId && files.assets.epoch === stamp.epoch;
  }

  static assertCurrent(files: ProjectFileService, stamp: ProjectStamp, work: string): void
  {
    if (!ProjectStampGuard.isCurrent(files, stamp)) {
      throw new Error(`The project or its song changed while ${work} ran; nothing was stored.`);
    }
  }
}
