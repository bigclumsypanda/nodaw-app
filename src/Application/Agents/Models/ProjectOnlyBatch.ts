import type { ProjectFile } from "@/Domain/Project/Interfaces/ProjectFile";

import type { MusicToolSetDependencies } from "../Interfaces/MusicToolSetDependencies";
import type { NoDawToolOutcome } from "../Types/NoDawToolOutcome";
import type { MusicToolSongs } from "./MusicToolSongs";

export class ProjectOnlyBatch
{
  static apply(
    context: { readonly projectFiles: MusicToolSetDependencies["projectFiles"]; readonly songs: MusicToolSongs },
    batch: { readonly revision: string; readonly summary: string; readonly details: Readonly<Record<string, unknown>>; readonly rejected: readonly string[] },
    projectEdit: (project: ProjectFile) => ProjectFile,
  ): NoDawToolOutcome
  {
    const { projectFiles, songs } = context;
    const { revision, summary } = batch;
    const details = batch.rejected.length === 0 ? batch.details : { ...batch.details, notApplied: batch.rejected };
    const project = projectFiles.current();

    if (project === null) {
      return { ok: false, error: "No project is open." };
    }

    if (!projectFiles.scores.matches(revision)) {
      return { ok: false, conflict: true, error: `${songs.otherSongNote(revision)}The song changed since you read it. Call get_song to read the current revision and retry.` };
    }

    const edited = projectEdit(project);

    if (JSON.stringify(edited) === JSON.stringify(project)) {
      return { ok: true, summary: `${summary}: nothing to change`, data: { revision, ...details } };
    }

    const previousRevision = projectFiles.revision;

    projectFiles.update(edited, summary, "agent-plugin-sound");

    return {
      ok: true,
      summary: `${summary} (plugin sounds)${songs.where()}`,
      previousRevision,
      revision: projectFiles.revision,
      data: { revision: projectFiles.scores.revision, changed: ["plugin-sounds"], ...details },
    };
  }
}
